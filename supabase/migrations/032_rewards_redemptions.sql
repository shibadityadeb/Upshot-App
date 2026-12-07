-- 032 ── Rewards & redemptions ────────────────────────────────────────────────
--
-- Admins create rewards with a coin cost. People spend coins to redeem them;
-- the request lands with the admin, who fulfils it manually and marks it done.
--
--   rewards              — catalog (admin-managed)
--   reward_redemptions   — one row per claim, with a status the admin advances
--   redeem_reward()      — atomic: checks balance, deducts coins, files the claim
--   notify on status     — person is told when admin fulfils/rejects their claim

-- 1 ── Catalog ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rewards (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL,
  description TEXT,
  coin_cost   INT NOT NULL CHECK (coin_cost >= 0),
  image_url   TEXT,
  stock       INT,                       -- NULL = unlimited
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  UUID REFERENCES profiles(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rewards_active ON rewards(is_active);

ALTER TABLE rewards ENABLE ROW LEVEL SECURITY;

-- Everyone signed in sees active rewards; admins see and manage all.
DROP POLICY IF EXISTS rewards_select ON rewards;
CREATE POLICY rewards_select ON rewards FOR SELECT USING (
  is_active = TRUE
  OR EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

DROP POLICY IF EXISTS rewards_admin_write ON rewards;
CREATE POLICY rewards_admin_write ON rewards FOR ALL USING (
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
) WITH CHECK (
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

-- 2 ── Redemptions ────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE redemption_status AS ENUM ('pending', 'fulfilled', 'rejected', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS reward_redemptions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reward_id    UUID NOT NULL REFERENCES rewards(id),
  reward_title TEXT NOT NULL,            -- snapshot, so history survives reward edits
  coins_spent  INT NOT NULL,
  status       redemption_status NOT NULL DEFAULT 'pending',
  admin_note   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  fulfilled_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_redemptions_user   ON reward_redemptions(user_id);
CREATE INDEX IF NOT EXISTS idx_redemptions_status ON reward_redemptions(status);

ALTER TABLE reward_redemptions ENABLE ROW LEVEL SECURITY;

-- A person sees their own; admins see all.
DROP POLICY IF EXISTS redemptions_select ON reward_redemptions;
CREATE POLICY redemptions_select ON reward_redemptions FOR SELECT USING (
  user_id = auth.uid()
  OR EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

-- No direct INSERT: claims only go through redeem_reward(). Admins update status.
DROP POLICY IF EXISTS redemptions_admin_update ON reward_redemptions;
CREATE POLICY redemptions_admin_update ON reward_redemptions FOR UPDATE USING (
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
) WITH CHECK (
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

-- 3 ── Atomic redeem ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION redeem_reward(p_reward_id UUID)
RETURNS reward_redemptions AS $$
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

  -- Deduct coins (trigger updates wallet_balances).
  INSERT INTO coin_transactions (user_id, type, amount, description, reference_type, reference_id)
  VALUES (v_user, 'redeemed', v_reward.coin_cost, 'Redeemed: ' || v_reward.title, 'reward', p_reward_id::text);

  IF v_reward.stock IS NOT NULL THEN
    UPDATE rewards SET stock = stock - 1 WHERE id = p_reward_id;
  END IF;

  INSERT INTO reward_redemptions (user_id, reward_id, reward_title, coins_spent, status)
  VALUES (v_user, p_reward_id, v_reward.title, v_reward.coin_cost, 'pending')
  RETURNING * INTO v_row;

  -- Tell the person.
  INSERT INTO notifications (user_id, title, body, type, reference_id)
  VALUES (
    v_user,
    'Redemption requested',
    'You redeemed "' || v_reward.title || '" for ' || v_reward.coin_cost || ' coins. Our team will reach out to arrange it.',
    'redemption',
    v_row.id::text
  );

  -- Tell every admin.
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
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 4 ── Notify the person when the admin advances their claim ───────────────────
CREATE OR REPLACE FUNCTION notify_redemption_status()
RETURNS TRIGGER AS $$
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
      -- Refund.
      INSERT INTO coin_transactions (user_id, type, amount, description, reference_type, reference_id)
      VALUES (NEW.user_id, 'bonus', NEW.coins_spent, 'Refund: ' || NEW.reward_title, 'reward_refund', NEW.id::text);
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_redemption_status ON reward_redemptions;
CREATE TRIGGER on_redemption_status
  BEFORE UPDATE ON reward_redemptions
  FOR EACH ROW EXECUTE FUNCTION notify_redemption_status();
