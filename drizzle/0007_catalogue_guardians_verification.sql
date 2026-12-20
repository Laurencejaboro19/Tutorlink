CREATE TYPE "public"."age_evidence" AS ENUM('declared', 'document_submitted', 'document_verified');--> statement-breakpoint
CREATE TYPE "public"."guardian_authority" AS ENUM('pending', 'verified', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."learner_kind" AS ENUM('self', 'ward');--> statement-breakpoint
CREATE TYPE "public"."verification_kind" AS ENUM('identity', 'guardianship', 'learner_age');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('not_started', 'pending', 'processing', 'under_review', 'needs_info', 'verified', 'rejected', 'expired', 'suspended');--> statement-breakpoint
ALTER TYPE "public"."academic_level" ADD VALUE IF NOT EXISTS 'postgraduate';--> statement-breakpoint
ALTER TYPE "public"."academic_level" ADD VALUE IF NOT EXISTS 'professional';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE IF NOT EXISTS 'course_image';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE IF NOT EXISTS 'verification_document';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE IF NOT EXISTS 'verification_frame';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE IF NOT EXISTS 'guardianship_evidence';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE IF NOT EXISTS 'age_evidence';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE IF NOT EXISTS 'chat_attachment';--> statement-breakpoint
CREATE TABLE "course_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"parent_id" integer,
	"slug" varchar(80) NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"icon" varchar(16),
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "education_levels" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(60) NOT NULL,
	"stage" "academic_level" NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "education_levels_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "learner_guardians" (
	"learner_id" uuid NOT NULL,
	"guardian_id" uuid NOT NULL,
	"relationship" varchar(30) NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"authority" "guardian_authority" DEFAULT 'pending' NOT NULL,
	"evidence_doc_id" uuid,
	"invited_by" uuid,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learner_guardians_learner_id_guardian_id_pk" PRIMARY KEY("learner_id","guardian_id")
);
--> statement-breakpoint
CREATE TABLE "learners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "learner_kind" NOT NULL,
	"user_id" uuid,
	"created_by" uuid NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"date_of_birth" date,
	"education_level_id" integer,
	"school_name" varchar(160),
	"institution" varchar(160),
	"faculty" varchar(120),
	"department" varchar(120),
	"course_of_study" varchar(160),
	"interests" text,
	"goals" text,
	"preferred_subject_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"age_evidence" "age_evidence" DEFAULT 'declared' NOT NULL,
	"age_evidence_doc_id" uuid,
	"allow_tutor_contact" boolean DEFAULT true NOT NULL,
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"learner_id" uuid,
	"kind" "verification_kind" NOT NULL,
	"role_context" varchar(12) NOT NULL,
	"status" "verification_status" DEFAULT 'pending' NOT NULL,
	"document_type" varchar(30),
	"document_number_enc" text,
	"document_number_last4" varchar(4),
	"document_doc_id" uuid,
	"challenge_nonce" varchar(64),
	"challenge_steps" text[],
	"challenge_issued_at" timestamp with time zone,
	"frame_doc_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"capture_checks" jsonb,
	"provider" varchar(30),
	"provider_ref" varchar(120),
	"provider_result" jsonb,
	"reviewer_id" uuid,
	"review_note" text,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"evidence_purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "learner_id" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "agreement_id" uuid;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "category_id" integer;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "icon" varchar(16);--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "image_doc_id" uuid;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "levels" "academic_level"[] DEFAULT '{}'::academic_level[] NOT NULL;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "prerequisites" text;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "featured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "sort_order" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "tutor_profiles" ADD COLUMN "teaching_methods" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "tutor_profiles" ADD COLUMN "skills" text;--> statement-breakpoint
ALTER TABLE "tutor_profiles" ADD COLUMN "base_rate_ngn" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "learner_guardians" ADD CONSTRAINT "learner_guardians_learner_id_learners_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learners"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learner_guardians" ADD CONSTRAINT "learner_guardians_guardian_id_users_id_fk" FOREIGN KEY ("guardian_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learners" ADD CONSTRAINT "learners_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learners" ADD CONSTRAINT "learners_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learners" ADD CONSTRAINT "learners_education_level_id_education_levels_id_fk" FOREIGN KEY ("education_level_id") REFERENCES "public"."education_levels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_requests" ADD CONSTRAINT "verification_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_requests" ADD CONSTRAINT "verification_requests_learner_id_learners_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learners"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_categories_parent_idx" ON "course_categories" USING btree ("parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "learner_guardians_guardian_idx" ON "learner_guardians" USING btree ("guardian_id");--> statement-breakpoint
CREATE UNIQUE INDEX "learners_self_uq" ON "learners" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "learners_created_by_idx" ON "learners" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "verification_requests_status_idx" ON "verification_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "verification_requests_user_idx" ON "verification_requests" USING btree ("user_id","kind");--> statement-breakpoint
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_category_id_course_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."course_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subjects_category_idx" ON "subjects" USING btree ("category_id","active");