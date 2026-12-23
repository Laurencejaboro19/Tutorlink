-- Undo 0018_printed_goods. Printed products go back to drafts of a kind the older release never sells.
-- Stops if a printed order was ever made, because those are kept for the books.
DO $$ BEGIN IF EXISTS (SELECT 1 FROM product_orders WHERE delivery = 'physical') THEN RAISE EXCEPTION 'printed orders exist; keep this release'; END IF; END $$;
ALTER TABLE "products" DISABLE TRIGGER tl_products_guard;
UPDATE products SET status = 'approved' WHERE delivery = 'physical' AND status = 'published';
ALTER TABLE "products" ENABLE TRIGGER tl_products_guard;
CREATE OR REPLACE FUNCTION tl_guard_product() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE staff boolean := coalesce(current_setting('app.staff_edit', true), '') = '1'; content_changed boolean := true;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.origin <> OLD.origin OR NEW.seller_id IS DISTINCT FROM OLD.seller_id THEN PERFORM tl_refuse('A product cannot change owner.'); END IF;
    content_changed := (NEW.title, NEW.description, NEW.category_id, NEW.subject_id, NEW.level, NEW.exam_id, NEW.cover_asset_id, NEW.length, NEW.price_ngn, NEW.revision)
      IS DISTINCT FROM (OLD.title, OLD.description, OLD.category_id, OLD.subject_id, OLD.level, OLD.exam_id, OLD.cover_asset_id, OLD.length, OLD.price_ngn, OLD.revision);
  END IF;
  IF NEW.origin = 'tutor' THEN
    -- Only Premium+ tutors who are verified may write, submit or put on sale.
    IF NOT staff AND (content_changed OR (NEW.status IN ('submitted','published') AND NEW.status IS DISTINCT FROM OLD.status)) THEN
      IF NOT tl_plan_allows(NEW.seller_id, 'marketplace.sell') THEN PERFORM tl_refuse('Selling on the marketplace is part of the Premium+ plan.'); END IF;
      IF tl_feature_requirement('marketplace.sell') <> 'none' AND NOT tl_is_verified(NEW.seller_id, 'tutor') THEN PERFORM tl_refuse('Complete your tutor verification to sell learning materials.'); END IF;
    END IF;
    IF NEW.status = 'published' AND (NEW.reviewed_by IS NULL OR NEW.reviewed_by = NEW.seller_id OR NEW.rights_confirmed_at IS NULL) THEN
      PERFORM tl_refuse('A product needs the seller''s rights confirmation and approval from TutorLink-NG before it goes on sale.');
    END IF;
  ELSE
    IF TG_OP = 'INSERT' AND NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.created_by AND admin_role IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM publishing_staff WHERE user_id = NEW.created_by) THEN
      PERFORM tl_refuse('Only the publishing team can create TutorLink Originals.');
    END IF;
    -- Commissioned work is not ours until the rights were assigned in writing.
    IF NEW.status = 'published' AND (NEW.rights_basis IS NULL OR (NEW.rights_basis = 'commissioned' AND NEW.rights_transferred IS NOT TRUE) OR (NEW.rights_expires_on IS NOT NULL AND NEW.rights_expires_on < current_date AND OLD.status IS DISTINCT FROM 'published')) THEN
      PERFORM tl_refuse('Record the rights to this work before publishing it.');
    END IF;
    IF NEW.status = 'published' AND NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.reviewed_by AND admin_role IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM publishing_staff WHERE user_id = NEW.reviewed_by AND role = 'academic_reviewer') THEN
      PERFORM tl_refuse('An Original needs an academic review before it is published.');
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION tl_guard_product_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'product_orders are kept for the books'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO p FROM products WHERE id = NEW.product_id;
    IF p.status <> 'published' OR p.origin <> NEW.origin OR p.seller_id IS DISTINCT FROM NEW.seller_id THEN PERFORM tl_refuse('This product is not on sale right now.'); END IF;
    IF (p.origin = 'tutor' AND NOT tl_seller_open(p.seller_id)) OR (p.origin = 'original' AND p.rights_expires_on < current_date) THEN PERFORM tl_refuse('This product is not on sale right now.'); END IF;
    IF tl_feature_requirement('marketplace.buy') <> 'none' AND NOT tl_is_verified(NEW.buyer_id, 'student', 'guardian', 'tutor') THEN PERFORM tl_refuse('Complete your verification to buy learning materials.'); END IF;
    RETURN NEW;
  END IF;
  -- The figures of a sale never change afterwards.
  IF (NEW.product_id, NEW.buyer_id, NEW.seller_id, NEW.gross_ngn, NEW.credit_ngn, NEW.amount_due_ngn, NEW.commission_ngn, NEW.seller_earning_ngn) IS DISTINCT FROM (OLD.product_id, OLD.buyer_id, OLD.seller_id, OLD.gross_ngn, OLD.credit_ngn, OLD.amount_due_ngn, OLD.commission_ngn, OLD.seller_earning_ngn)
    OR (OLD.status IN ('paid','refunded') AND (NEW.net_payable_ngn, NEW.processing_fee_ngn) IS DISTINCT FROM (OLD.net_payable_ngn, OLD.processing_fee_ngn)) THEN
    RAISE EXCEPTION 'the figures of a sale cannot be changed';
  END IF;
  IF OLD.status = 'refunded' AND NEW.status <> 'refunded' THEN RAISE EXCEPTION 'a refunded sale stays refunded'; END IF;
  RETURN NEW;
END $$;
DROP TABLE "product_deliveries";
DROP FUNCTION tl_guard_product_delivery();
ALTER TABLE "product_orders" DROP CONSTRAINT "product_orders_delivery_ck";
ALTER TABLE "products" DROP CONSTRAINT "products_ck";
ALTER TABLE "products" ADD CONSTRAINT "products_ck" CHECK (
  "origin" IN ('tutor','original') AND "price_ngn" >= 0 AND "delivery" IN ('digital','physical') AND ("stock" IS NULL OR "stock" >= 0)
  AND (("origin" = 'tutor') = ("seller_id" IS NOT NULL)) AND ("status" <> 'published' OR ("live_version" >= 1 AND "delivery" = 'digital'))
  AND ("rights_basis" IS NULL OR "rights_basis" IN ('owned','licensed','commissioned')));
DROP INDEX "product_orders_owned_uq";
ALTER TABLE "product_orders" DROP COLUMN "delivery", DROP COLUMN "quantity", DROP COLUMN "delivery_fee_ngn";
ALTER TABLE "products" DROP COLUMN "delivery_fee_ngn", DROP COLUMN "delivery_note";
CREATE UNIQUE INDEX "product_orders_owned_uq" ON "product_orders" USING btree ("buyer_id","product_id") WHERE status = 'paid';
