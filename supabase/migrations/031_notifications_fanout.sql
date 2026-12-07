-- 031 ── Notifications fan-out: email + push on every notification ───────────
--
-- Every row inserted into public.notifications is delivered to the recipient's
-- email (Gmail SMTP) and registered devices (Expo push) by the
-- `send-notification` Edge Function. This migration wires that up:
--
--   1. push_tokens      — one row per device, so the function knows where to push
--   2. notify_fanout()  — AFTER INSERT trigger that calls the Edge Function
--                         through pg_net, reading the URL + service key from Vault
--   3. welcome notice   — new signups get a "Welcome to Upshot" notification,
--                         which itself fans out to a welcome email
--
-- The service role key is NOT stored in this file. After applying the migration,
-- store it once in Vault (see deploy notes):
--   select vault.create_secret('<SERVICE_ROLE_KEY>', 'service_role_key');
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');

-- 1 ── Device push tokens ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS push_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token      TEXT NOT NULL,
  platform   TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (token)
);

CREATE INDEX IF NOT EXISTS idx_push_tokens_user_id ON push_tokens(user_id);

ALTER TABLE push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS push_tokens_select ON push_tokens;
CREATE POLICY push_tokens_select ON push_tokens FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS push_tokens_insert ON push_tokens;
CREATE POLICY push_tokens_insert ON push_tokens FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS push_tokens_update ON push_tokens;
CREATE POLICY push_tokens_update ON push_tokens FOR UPDATE
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS push_tokens_delete ON push_tokens;
CREATE POLICY push_tokens_delete ON push_tokens FOR DELETE
  USING (user_id = auth.uid());

-- 2 ── Fan-out trigger ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION notify_fanout()
RETURNS TRIGGER AS $$
DECLARE
  v_url   TEXT;
  v_key   TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url  FROM vault.decrypted_secrets WHERE name = 'project_url'       LIMIT 1;
  SELECT decrypted_secret INTO v_key  FROM vault.decrypted_secrets WHERE name = 'service_role_key'  LIMIT 1;

  -- If secrets aren't configured yet, do nothing (the notification row is still
  -- saved; only the email/push side-effect is skipped).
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
    timeout_milliseconds := 5000
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never let a delivery failure block the insert.
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_notification_created ON notifications;
CREATE TRIGGER on_notification_created
  AFTER INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION notify_fanout();

-- 3 ── Welcome notification on signup ─────────────────────────────────────────
-- Extends handle_new_user so a new account gets a welcome notification, which
-- fans out to a welcome email through the trigger above.
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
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
$$ LANGUAGE plpgsql SECURITY DEFINER;
