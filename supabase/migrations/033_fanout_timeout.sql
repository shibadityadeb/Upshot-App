-- 033_fanout_timeout.sql
--
-- Raise the notify_fanout() trigger's pg_net timeout from 5s to 20s.
--
-- The send-notification Edge Function cold-starts by loading its npm bundle
-- (@supabase/supabase-js + nodemailer) and then performs a Gmail SMTP
-- handshake. On a cold invocation this routinely takes longer than the old
-- 5000 ms, so pg_net recorded the request as timed_out even though the
-- function ran to completion and the email was sent. 20s gives SMTP room and
-- keeps net._http_response clean (status 200), without blocking the INSERT
-- (pg_net dispatches asynchronously).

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
    timeout_milliseconds := 20000
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
