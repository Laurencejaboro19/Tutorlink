-- Printed goods: copies in stock, delivery cost, where an order goes and how far it is.
-- Undo with drizzle/rollback/0018_printed_goods.down.sql.
CREATE TABLE "product_deliveries" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"status" varchar(9) DEFAULT 'waiting' NOT NULL,
	"name" varchar(120) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"address" varchar(300) NOT NULL,
	"state" varchar(60) NOT NULL,
	"note" varchar(200) DEFAULT '' NOT NULL,
	"courier" varchar(200) DEFAULT '' NOT NULL,
	"sent_at" timestamp with time zone,
	"arrived_at" timestamp with time zone,
	"arrived_how" varchar(6),
	"late_told_at" timestamp with time zone,
	"erased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "product_orders_owned_uq";--> statement-breakpoint
ALTER TABLE "product_orders" ADD COLUMN "delivery" varchar(8) DEFAULT 'digital' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_orders" ADD COLUMN "quantity" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_orders" ADD COLUMN "delivery_fee_ngn" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "delivery_fee_ngn" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "delivery_note" varchar(200) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_deliveries" ADD CONSTRAINT "product_deliveries_order_id_product_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."product_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_deliveries_status_idx" ON "product_deliveries" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "product_orders_owned_uq" ON "product_orders" USING btree ("buyer_id","product_id") WHERE status = 'paid' and delivery = 'digital';
--> statement-breakpoint
ALTER TABLE "products" DROP CONSTRAINT "products_ck";
--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_ck" CHECK (
  "origin" IN ('tutor','original') AND "price_ngn" >= 0 AND "delivery" IN ('digital','physical') AND ("stock" IS NULL OR "stock" >= 0)
  AND (("origin" = 'tutor') = ("seller_id" IS NOT NULL)) AND ("status" <> 'published' OR ("live_version" >= 1 AND ("delivery" = 'digital' OR "stock" IS NOT NULL)))
  AND "delivery_fee_ngn" >= 0
  AND ("rights_basis" IS NULL OR "rights_basis" IN ('owned','licensed','commissioned')));
--> statement-breakpoint
ALTER TABLE "product_orders" ADD CONSTRAINT "product_orders_delivery_ck" CHECK (
  "delivery" IN ('digital','physical') AND "quantity" BETWEEN 1 AND 10 AND "delivery_fee_ngn" >= 0
  AND ("delivery" = 'physical' OR ("quantity" = 1 AND "delivery_fee_ngn" = 0)) AND "commission_ngn" <= "gross_ngn" - "delivery_fee_ngn");
--> statement-breakpoint
ALTER TABLE "product_deliveries" ADD CONSTRAINT "product_deliveries_ck" CHECK (
  "status" IN ('waiting','to_send','sent','arrived','cancelled') AND ("status" <> 'sent' OR ("sent_at" IS NOT NULL AND "courier" <> ''))
  AND ("status" <> 'arrived' OR ("arrived_at" IS NOT NULL AND "arrived_how" IN ('buyer','time','staff'))));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_product() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE staff boolean := coalesce(current_setting('app.staff_edit', true), '') = '1'; content_changed boolean := true;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.origin <> OLD.origin OR NEW.seller_id IS DISTINCT FROM OLD.seller_id THEN PERFORM tl_refuse('A product cannot change owner.'); END IF;
    content_changed := (NEW.title, NEW.description, NEW.category_id, NEW.subject_id, NEW.level, NEW.exam_id, NEW.cover_asset_id, NEW.length, NEW.price_ngn, NEW.revision, NEW.delivery_fee_ngn, NEW.delivery_note)
      IS DISTINCT FROM (OLD.title, OLD.description, OLD.category_id, OLD.subject_id, OLD.level, OLD.exam_id, OLD.cover_asset_id, OLD.length, OLD.price_ngn, OLD.revision, OLD.delivery_fee_ngn, OLD.delivery_note);
    IF NEW.delivery <> OLD.delivery AND OLD.live_version > 0 THEN PERFORM tl_refuse('Something already on sale cannot change between printed and download.'); END IF;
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
CREATE OR REPLACE FUNCTION tl_guard_product_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'product_orders are kept for the books'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO p FROM products WHERE id = NEW.product_id;
    IF p.status <> 'published' OR p.origin <> NEW.origin OR p.seller_id IS DISTINCT FROM NEW.seller_id THEN PERFORM tl_refuse('This product is not on sale right now.'); END IF;
    IF (p.origin = 'tutor' AND NOT tl_seller_open(p.seller_id)) OR (p.origin = 'original' AND p.rights_expires_on < current_date) THEN PERFORM tl_refuse('This product is not on sale right now.'); END IF;
    IF tl_feature_requirement('marketplace.buy') <> 'none' AND NOT tl_is_verified(NEW.buyer_id, 'student', 'guardian', 'tutor') THEN PERFORM tl_refuse('Complete your verification to buy learning materials.'); END IF;
    -- What is charged is always the price on the shelf, times the copies, plus the delivery cost.
    IF NEW.delivery <> p.delivery OR NEW.gross_ngn <> p.price_ngn * NEW.quantity + (CASE WHEN p.delivery = 'physical' THEN p.delivery_fee_ngn ELSE 0 END) THEN PERFORM tl_refuse('The price changed. Please start the order again.'); END IF;
    RETURN NEW;
  END IF;
  -- The figures of a sale never change afterwards.
  IF (NEW.delivery, NEW.quantity, NEW.delivery_fee_ngn, NEW.product_id, NEW.buyer_id, NEW.seller_id, NEW.gross_ngn, NEW.credit_ngn, NEW.amount_due_ngn, NEW.commission_ngn, NEW.seller_earning_ngn) IS DISTINCT FROM (OLD.delivery, OLD.quantity, OLD.delivery_fee_ngn, OLD.product_id, OLD.buyer_id, OLD.seller_id, OLD.gross_ngn, OLD.credit_ngn, OLD.amount_due_ngn, OLD.commission_ngn, OLD.seller_earning_ngn)
    OR (OLD.status IN ('paid','refunded') AND (NEW.net_payable_ngn, NEW.processing_fee_ngn) IS DISTINCT FROM (OLD.net_payable_ngn, OLD.processing_fee_ngn)) THEN
    RAISE EXCEPTION 'the figures of a sale cannot be changed';
  END IF;
  IF OLD.status = 'refunded' AND NEW.status <> 'refunded' THEN RAISE EXCEPTION 'a refunded sale stays refunded'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- A delivery only moves forward, and only a paid order can be sent.
CREATE OR REPLACE FUNCTION tl_guard_product_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record;
BEGIN
  SELECT status, delivery INTO o FROM product_orders WHERE id = NEW.order_id;
  IF TG_OP = 'INSERT' THEN
    IF o.delivery <> 'physical' OR NEW.status <> 'waiting' THEN RAISE EXCEPTION 'only a printed order is delivered'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.status <> OLD.status THEN
    IF OLD.status = 'arrived' OR (OLD.status = 'sent' AND NEW.status <> 'arrived') THEN RAISE EXCEPTION 'a delivery only moves forward'; END IF;
    IF NEW.status IN ('to_send','sent','arrived') AND o.status <> 'paid' THEN PERFORM tl_refuse('This order has not been paid.'); END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_product_deliveries_guard BEFORE INSERT OR UPDATE ON "product_deliveries" FOR EACH ROW EXECUTE FUNCTION tl_guard_product_delivery();
