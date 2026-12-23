CREATE TYPE "public"."access_status" AS ENUM('not_started', 'pending', 'under_review', 'needs_info', 'approved', 'rejected', 'suspended', 'expired');--> statement-breakpoint
CREATE TYPE "public"."verify_role" AS ENUM('tutor', 'student', 'guardian');--> statement-breakpoint
CREATE TABLE "guardian_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"learner_id" uuid NOT NULL,
	"guardian_id" uuid NOT NULL,
	"version" varchar(20) NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "verification_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "verify_role" NOT NULL,
	"from_status" "access_status",
	"to_status" "access_status" NOT NULL,
	"actor_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_feature_rules" (
	"feature" varchar(40) PRIMARY KEY NOT NULL,
	"requirement" varchar(10) NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "verify_role" NOT NULL,
	"status" "access_status" DEFAULT 'not_started' NOT NULL,
	"reason" text,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"expires_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"suspended_by" uuid,
	"held_at" timestamp with time zone,
	"relist_on_reinstate" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_role_requirements" (
	"role" "verify_role" NOT NULL,
	"component" varchar(20) NOT NULL,
	"required" boolean NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verification_role_requirements_role_component_pk" PRIMARY KEY("role","component")
);
--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "document_number_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "liveness_status" varchar(12) DEFAULT 'not_run' NOT NULL;--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "liveness_method" varchar(30);--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "liveness_evidence" jsonb;--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "face_match_status" varchar(20) DEFAULT 'not_run' NOT NULL;--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "face_match_score" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "consent_version" varchar(20);--> statement-breakpoint
ALTER TABLE "verification_requests" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guardian_consents" ADD CONSTRAINT "guardian_consents_learner_id_learners_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learners"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_consents" ADD CONSTRAINT "guardian_consents_guardian_id_users_id_fk" FOREIGN KEY ("guardian_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_events" ADD CONSTRAINT "verification_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_profiles" ADD CONSTRAINT "verification_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "guardian_consents_active_uq" ON "guardian_consents" USING btree ("learner_id","guardian_id") WHERE withdrawn_at is null;--> statement-breakpoint
CREATE INDEX "verification_events_user_idx" ON "verification_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "verification_profiles_uq" ON "verification_profiles" USING btree ("user_id","role");--> statement-breakpoint
CREATE INDEX "verification_profiles_status_idx" ON "verification_profiles" USING btree ("status","updated_at");