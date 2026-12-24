-- Undo 0019_profile_settings. Loses only what the new pages saved: date and time format, privacy
-- choices, in-app choices, unconfirmed new addresses and account requests. The older release never reads
-- them. The value 'change_email' stays in the token_purpose type, because Postgres cannot take a value out;
-- the older release never uses it.
DROP TRIGGER IF EXISTS tl_users_admin_role ON users;
DROP FUNCTION IF EXISTS tl_guard_admin_role();
DROP TABLE IF EXISTS "account_requests";
DELETE FROM one_time_tokens WHERE purpose = 'change_email';
ALTER TABLE "users" DROP COLUMN IF EXISTS "in_app_prefs", DROP COLUMN IF EXISTS "date_format", DROP COLUMN IF EXISTS "time_format", DROP COLUMN IF EXISTS "privacy", DROP COLUMN IF EXISTS "pending_email", DROP COLUMN IF EXISTS "deactivated_at";
