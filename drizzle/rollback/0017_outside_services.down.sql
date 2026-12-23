DROP TRIGGER IF EXISTS tl_users_phone ON users;
DROP FUNCTION IF EXISTS tl_phone_changed();
DROP TABLE IF EXISTS phone_codes, service_calls;
ALTER TABLE documents DROP COLUMN IF EXISTS scan_status, DROP COLUMN IF EXISTS scan_attempts;
ALTER TABLE newsletter_recipients DROP COLUMN IF EXISTS delivered_at;
ALTER TABLE payouts DROP COLUMN IF EXISTS method, DROP COLUMN IF EXISTS manual_ref;
ALTER TABLE product_files DROP COLUMN IF EXISTS scan_status, DROP COLUMN IF EXISTS scan_attempts, DROP COLUMN IF EXISTS scanned_at;
ALTER TABLE tutor_bank_accounts DROP COLUMN IF EXISTS name_checked_at;
ALTER TABLE verification_requests DROP COLUMN IF EXISTS check_attempts, DROP COLUMN IF EXISTS check_due_at;
