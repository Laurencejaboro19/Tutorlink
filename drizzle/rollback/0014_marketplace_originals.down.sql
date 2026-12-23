-- Take a backup of product_orders first if anything was ever sold: the money records in payments and ledger_entries stay.
DROP TABLE IF EXISTS product_events, product_contributors, publishing_staff, copyright_claims, product_issues, product_downloads, product_reviews, product_orders, product_versions, product_files, products, product_categories;
DROP TYPE IF EXISTS product_order_status, product_status;
ALTER TABLE payments DROP COLUMN IF EXISTS product_order_id;
ALTER TABLE refunds DROP COLUMN IF EXISTS product_order_id;
ALTER TABLE ledger_entries DROP COLUMN IF EXISTS product_order_id;
-- The enum values payment_purpose.product and ledger_kind.originals_sale stay: Postgres cannot remove them, and unused they do nothing.
