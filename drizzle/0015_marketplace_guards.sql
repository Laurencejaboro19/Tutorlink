-- Marketplace and TutorLink Originals: limits, guards and the starting shelves.
-- Undo with drizzle/rollback/0015_marketplace_guards.down.sql.
ALTER TABLE "products" ADD CONSTRAINT "products_ck" CHECK (
  "origin" IN ('tutor','original') AND "price_ngn" >= 0 AND "delivery" IN ('digital','physical') AND ("stock" IS NULL OR "stock" >= 0)
  AND (("origin" = 'tutor') = ("seller_id" IS NOT NULL)) AND ("status" <> 'published' OR ("live_version" >= 1 AND "delivery" = 'digital'))
  AND ("rights_basis" IS NULL OR "rights_basis" IN ('owned','licensed','commissioned')));
--> statement-breakpoint
ALTER TABLE "product_files" ADD CONSTRAINT "product_files_ck" CHECK ("kind" IN ('main','preview','rights') AND "size_bytes" > 0 AND ("removed_in" IS NULL OR "removed_in" >= "added_in"));
--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_ck" CHECK ("rating" BETWEEN 1 AND 5);
--> statement-breakpoint
ALTER TABLE "product_orders" ADD CONSTRAINT "product_orders_ck" CHECK (
  "gross_ngn" >= 0 AND "credit_ngn" >= 0 AND "amount_due_ngn" = "gross_ngn" - "credit_ngn" AND "commission_ngn" BETWEEN 0 AND "gross_ngn"
  AND "seller_earning_ngn" = CASE WHEN "origin" = 'tutor' THEN "gross_ngn" - "commission_ngn" ELSE 0 END
  AND "net_payable_ngn" BETWEEN 0 AND "seller_earning_ngn" AND (("origin" = 'tutor') = ("seller_id" IS NOT NULL)) AND ("seller_id" IS NULL OR "seller_id" <> "buyer_id"));
--> statement-breakpoint
-- May this tutor's products be sold right now? Verified, in good standing, and on Premium+ (or within the days of grace after it ends).
CREATE OR REPLACE FUNCTION tl_seller_open(uid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM users u WHERE u.id = uid AND u.status = 'active' AND u.deleted_at IS NULL)
    AND (tl_feature_requirement('marketplace.sell') = 'none' OR tl_is_verified(uid, 'tutor'))
    AND EXISTS (
      SELECT 1 FROM subscriptions s JOIN plan_entitlements e ON e.plan_code = s.plan_code AND e.feature = 'marketplace.sell' AND e.allowed
      WHERE s.tutor_id = uid AND s.status IN ('active','expired') AND s.starts_at <= now()
        AND s.ends_at > now() - make_interval(days => coalesce((SELECT (value #>> '{}')::int FROM platform_settings WHERE key = 'marketplace.lapse_grace_days'), 7)));
$$;
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TRIGGER tl_products_guard BEFORE INSERT OR UPDATE ON "products" FOR EACH ROW EXECUTE FUNCTION tl_guard_product();
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TRIGGER tl_product_orders_guard BEFORE INSERT OR UPDATE OR DELETE ON "product_orders" FOR EACH ROW EXECUTE FUNCTION tl_guard_product_order();
--> statement-breakpoint
-- Reviews come only from people who bought and still own the product.
CREATE OR REPLACE FUNCTION tl_guard_product_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM product_orders WHERE id = NEW.order_id AND buyer_id = NEW.buyer_id AND product_id = NEW.product_id AND status = 'paid') THEN PERFORM tl_refuse('Only buyers can review a product.'); END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_product_reviews_guard BEFORE INSERT ON "product_reviews" FOR EACH ROW EXECUTE FUNCTION tl_guard_product_review();
--> statement-breakpoint
INSERT INTO "product_categories" ("slug","name","scope","sort_order") VALUES
 ('textbooks','PDF textbooks','marketplace',1),('study-materials','Study materials','marketplace',2),('lecture-notes','Lecture notes','marketplace',3),('past-questions','Past questions','marketplace',4),('revision-guides','Revision guides','marketplace',5),('workbooks','Workbooks','marketplace',6),('video-lessons','Video lessons','marketplace',7),('practice-questions','Practice questions','marketplace',8),('mock-exams','Mock examinations','marketplace',9),('presentations','Presentations','marketplace',10),('lab-manuals','Laboratory manuals','marketplace',11),
 ('o-digital-textbooks','Digital textbooks','originals',1),('o-e-books','E-books','originals',2),('o-waec','WAEC preparation','originals',3),('o-neco','NECO preparation','originals',4),('o-jamb','JAMB preparation','originals',5),('o-subject-guides','Subject revision guides','originals',6),('o-practice-questions','Practice questions','originals',7),('o-workbooks','Workbooks','originals',8),('o-video-courses','Video courses','originals',9),('o-recorded-lessons','Recorded lessons','originals',10),('o-interactive','Interactive learning packages','originals',11),('o-lab-guides','Laboratory guides','originals',12),('o-presentations','Educational presentations','originals',13)
ON CONFLICT DO NOTHING;
