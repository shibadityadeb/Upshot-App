-- 035 ── App release / forced-update config ──────────────────────────────────
--
-- A single-row table the mobile app reads on launch to decide whether to prompt
-- the user to update. Bump `latest_version_code` to the newest build's Android
-- versionCode each release and installed apps (that contain the update check)
-- will prompt. Set `force_update` true, or raise `min_version_code`, to make the
-- prompt non-dismissable.
--
-- Readable by everyone (anon + authenticated) — it contains no secrets, only
-- public release metadata. Writes are restricted to the service role.

CREATE TABLE IF NOT EXISTS app_release (
  id                  INT PRIMARY KEY DEFAULT 1,
  latest_version_code INT NOT NULL,
  min_version_code    INT NOT NULL DEFAULT 0,
  android_store_url   TEXT NOT NULL,
  update_title        TEXT NOT NULL DEFAULT 'Update available',
  update_message      TEXT NOT NULL DEFAULT 'A new version of Upshot is available. Please update for the latest features and fixes.',
  force_update        BOOLEAN NOT NULL DEFAULT false,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT app_release_single_row CHECK (id = 1)
);

ALTER TABLE app_release ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_release_read ON app_release;
CREATE POLICY app_release_read ON app_release FOR SELECT USING (true);

GRANT SELECT ON app_release TO anon, authenticated;

-- Seed the single row. latest_version_code is updated to the real build number
-- after each production build is published.
INSERT INTO app_release (id, latest_version_code, min_version_code, android_store_url)
VALUES (1, 13, 0, 'https://play.google.com/store/apps/details?id=upshot.ap')
ON CONFLICT (id) DO NOTHING;
