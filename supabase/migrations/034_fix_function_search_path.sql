-- 034_fix_function_search_path.sql
--
-- FIX: new user signups returned 500 "Database error saving new user".
--
-- supabase_auth_admin (the role Supabase Auth uses when inserting into
-- auth.users) runs with search_path=auth. Our SECURITY DEFINER trigger
-- functions did NOT pin their own search_path, so they inherited `auth` and
-- unqualified references like `profiles`, `wallet_balances`, `notifications`
-- resolved to the auth schema (where they don't exist) → the whole signup
-- transaction aborted.
--
-- Migration 031's CREATE OR REPLACE of handle_new_user dropped the implicit
-- search_path it previously relied on, which is why signups broke.
--
-- Fix: pin `SET search_path = public, extensions` on every SECURITY DEFINER
-- function that touches public tables, so they resolve correctly regardless of
-- the caller's role. (notify_fanout already schema-qualifies vault./net., but
-- we pin it too for safety.)

-- 1 ── Signup handler ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  INSERT INTO profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'people')
  );
  INSERT INTO wallet_balances (user_id, total_earned, total_redeemed, current_balance)
  VALUES (NEW.id, 0, 0, 0);
  INSERT INTO notifications (user_id, title, body, type)
  VALUES (
    NEW.id,
    'Welcome to Upshot 🎉',
    'Your account is ready. Discover events, workshops and meetups happening around you — and apply in a tap.',
    'welcome'
  );
  RETURN NEW;
END;
$$;

-- 2 ── Notification fan-out (20s timeout, from 033) ───────────────────────────
CREATE OR REPLACE FUNCTION notify_fanout()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_url   TEXT;
  v_key   TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url  FROM vault.decrypted_secrets WHERE name = 'project_url'       LIMIT 1;
  SELECT decrypted_secret INTO v_key  FROM vault.decrypted_secrets WHERE name = 'service_role_key'  LIMIT 1;

  IF v_url IS NULL OR v_key IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/send-notification',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body    := jsonb_build_object('record', jsonb_build_object(
      'id',           NEW.id,
      'user_id',      NEW.user_id,
      'title',        NEW.title,
      'body',         NEW.body,
      'type',         NEW.type,
      'reference_id', NEW.reference_id
    )),
    timeout_milliseconds := 20000
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

-- 3 ── Atomic redeem (from 032) ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION redeem_reward(p_reward_id UUID)
RETURNS reward_redemptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user    UUID := auth.uid();
  v_reward  rewards%ROWTYPE;
  v_balance INT;
  v_row     reward_redemptions%ROWTYPE;
  v_admin   RECORD;
  v_name    TEXT;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_reward FROM rewards WHERE id = p_reward_id FOR UPDATE;
  IF NOT FOUND OR v_reward.is_active = FALSE THEN
    RAISE EXCEPTION 'Reward not available';
  END IF;

  IF v_reward.stock IS NOT NULL AND v_reward.stock <= 0 THEN
    RAISE EXCEPTION 'Out of stock';
  END IF;

  SELECT current_balance INTO v_balance FROM wallet_balances WHERE user_id = v_user;
  IF v_balance IS NULL OR v_balance < v_reward.coin_cost THEN
    RAISE EXCEPTION 'Not enough coins';
  END IF;

  INSERT INTO coin_transactions (user_id, type, amount, description, reference_type, reference_id)
  VALUES (v_user, 'redeemed', v_reward.coin_cost, 'Redeemed: ' || v_reward.title, 'reward', p_reward_id::text);

  IF v_reward.stock IS NOT NULL THEN
    UPDATE rewards SET stock = stock - 1 WHERE id = p_reward_id;
  END IF;

  INSERT INTO reward_redemptions (user_id, reward_id, reward_title, coins_spent, status)
  VALUES (v_user, p_reward_id, v_reward.title, v_reward.coin_cost, 'pending')
  RETURNING * INTO v_row;

  INSERT INTO notifications (user_id, title, body, type, reference_id)
  VALUES (
    v_user,
    'Redemption requested',
    'You redeemed "' || v_reward.title || '" for ' || v_reward.coin_cost || ' coins. Our team will reach out to arrange it.',
    'redemption',
    v_row.id::text
  );

  SELECT COALESCE(NULLIF(full_name, ''), email) INTO v_name FROM profiles WHERE id = v_user;
  FOR v_admin IN SELECT id FROM profiles WHERE role = 'admin' LOOP
    INSERT INTO notifications (user_id, title, body, type, reference_id)
    VALUES (
      v_admin.id,
      'New reward redemption',
      COALESCE(v_name, 'A user') || ' redeemed "' || v_reward.title || '" (' || v_reward.coin_cost || ' coins).',
      'redemption_admin',
      v_row.id::text
    );
  END LOOP;

  RETURN v_row;
END;
$$;

-- 4 ── Redemption status notifier (from 032) ──────────────────────────────────
CREATE OR REPLACE FUNCTION notify_redemption_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'fulfilled' THEN
      NEW.fulfilled_at := now();
      INSERT INTO notifications (user_id, title, body, type, reference_id)
      VALUES (NEW.user_id, 'Reward fulfilled 🎁',
              'Your "' || NEW.reward_title || '" has been fulfilled. Check your email for details.',
              'redemption', NEW.id::text);
    ELSIF NEW.status = 'rejected' THEN
      INSERT INTO notifications (user_id, title, body, type, reference_id)
      VALUES (NEW.user_id, 'Redemption update',
              'Your "' || NEW.reward_title || '" redemption could not be completed and your coins have been refunded.',
              'redemption', NEW.id::text);
      INSERT INTO coin_transactions (user_id, type, amount, description, reference_type, reference_id)
      VALUES (NEW.user_id, 'bonus', NEW.coins_spent, 'Refund: ' || NEW.reward_title, 'reward_refund', NEW.id::text);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
