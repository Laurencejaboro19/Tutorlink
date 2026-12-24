ALTER TYPE "public"."token_purpose" ADD VALUE IF NOT EXISTS 'change_email';--> statement-breakpoint
CREATE TABLE "account_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" varchar(24) NOT NULL,
	"status" varchar(12) DEFAULT 'open' NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"reason" text,
	"decision_note" text,
	"handled_by" uuid,
	"handled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_requests_kind_ck" CHECK ("account_requests"."kind" in ('identity_change', 'data_copy', 'deactivation', 'deletion')),
	CONSTRAINT "account_requests_status_ck" CHECK ("account_requests"."status" in ('open', 'done', 'declined', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "in_app_prefs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "date_format" varchar(12) DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "time_format" varchar(4) DEFAULT '24' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "privacy" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pending_email" varchar(254);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "account_requests" ADD CONSTRAINT "account_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_requests" ADD CONSTRAINT "account_requests_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_requests_one_open_uq" ON "account_requests" USING btree ("user_id","kind") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "account_requests_open_idx" ON "account_requests" USING btree ("status","kind","created_at");--> statement-breakpoint
-- An admin role may only change by a Super Admin, an accepted invitation, or the first setup.
-- The app says which one it is for the length of one transaction (src/db/admin-change.ts); this checks that it is true.
CREATE FUNCTION tl_guard_admin_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE authority text := coalesce(current_setting('app.admin_change', true), '');
BEGIN
  IF NEW.admin_role IS NOT DISTINCT FROM OLD.admin_role THEN RETURN NEW; END IF;
  -- Closing an account always takes its admin role away.
  IF NEW.admin_role IS NULL AND NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF authority = 'setup' AND OLD.admin_role IS NULL AND NEW.admin_role = 'super' AND NEW.email_verified_at IS NOT NULL THEN RETURN NEW; END IF;
  IF authority = 'invite' AND OLD.admin_role IS NULL AND EXISTS (SELECT 1 FROM admin_invites WHERE accepted_by = NEW.id AND role = NEW.admin_role AND revoked_at IS NULL AND accepted_at > now() - interval '5 minutes') THEN RETURN NEW; END IF;
  IF authority ~ '^[0-9a-f-]{36}$' AND authority::uuid <> NEW.id AND EXISTS (SELECT 1 FROM users WHERE id = authority::uuid AND admin_role = 'super' AND status = 'active' AND deleted_at IS NULL) THEN RETURN NEW; END IF;
  PERFORM tl_refuse('Only a Super Admin can change an admin role.');
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_users_admin_role BEFORE UPDATE OF admin_role ON users FOR EACH ROW EXECUTE FUNCTION tl_guard_admin_role();
