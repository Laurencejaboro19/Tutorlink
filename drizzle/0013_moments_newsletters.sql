CREATE TABLE "email_suppressions" (
	"email" varchar(254) PRIMARY KEY NOT NULL,
	"reason" varchar(12) NOT NULL,
	"detail" varchar(300),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" varchar(12) NOT NULL,
	"storage_key" text NOT NULL,
	"download_url" text,
	"content_type" varchar(40) NOT NULL,
	"size_bytes" integer NOT NULL,
	"alt" varchar(200) DEFAULT '' NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "newsletter_automations" (
	"key" varchar(30) PRIMARY KEY NOT NULL,
	"name" varchar(80) NOT NULL,
	"description" varchar(240) NOT NULL,
	"trigger" varchar(12) NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"subject" varchar(150) NOT NULL,
	"preheader" varchar(200) DEFAULT '' NOT NULL,
	"blocks" jsonb NOT NULL,
	"audience" jsonb NOT NULL,
	"status" varchar(8) DEFAULT 'off' NOT NULL,
	"activated_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"last_run_note" varchar(200),
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "newsletter_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"subject" varchar(150) NOT NULL,
	"preheader" varchar(200) DEFAULT '' NOT NULL,
	"blocks" jsonb NOT NULL,
	"audience" jsonb NOT NULL,
	"also_notify" boolean DEFAULT false NOT NULL,
	"status" varchar(12) DEFAULT 'draft' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"automation_key" varchar(30),
	"run_key" varchar(80),
	"recipient_count" integer DEFAULT 0 NOT NULL,
	"review_note" varchar(300),
	"created_by" uuid,
	"updated_by" uuid,
	"submitted_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_campaigns_run_key_unique" UNIQUE("run_key")
);
--> statement-breakpoint
CREATE TABLE "newsletter_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"url" varchar(600) NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "newsletter_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"email" varchar(254) NOT NULL,
	"status" varchar(12) DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" varchar(300),
	"provider_id" varchar(120),
	"sent_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"clicked_at" timestamp with time zone,
	"unsubscribed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "newsletter_subscriptions" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"subscribed" boolean NOT NULL,
	"source" varchar(20) NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "theme_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(40),
	"name" varchar(80) NOT NULL,
	"kind" varchar(12) DEFAULT 'theme' NOT NULL,
	"rule" jsonb NOT NULL,
	"lead_days" smallint DEFAULT 0 NOT NULL,
	"tail_days" smallint DEFAULT 0 NOT NULL,
	"message" varchar(200) NOT NULL,
	"link_label" varchar(40),
	"link_href" varchar(300),
	"palette" jsonb NOT NULL,
	"motif" varchar(20) DEFAULT 'star' NOT NULL,
	"animation" varchar(20) DEFAULT 'none' NOT NULL,
	"doodle_asset_id" uuid,
	"hero_asset_id" uuid,
	"interaction" jsonb DEFAULT '{"type":"none"}'::jsonb NOT NULL,
	"priority" smallint DEFAULT 50 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"forced_until" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "theme_events_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "newsletter_links" ADD CONSTRAINT "newsletter_links_campaign_id_newsletter_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."newsletter_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_recipients" ADD CONSTRAINT "newsletter_recipients_campaign_id_newsletter_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."newsletter_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_recipients" ADD CONSTRAINT "newsletter_recipients_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_subscriptions" ADD CONSTRAINT "newsletter_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_events" ADD CONSTRAINT "theme_events_doodle_asset_id_media_assets_id_fk" FOREIGN KEY ("doodle_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_events" ADD CONSTRAINT "theme_events_hero_asset_id_media_assets_id_fk" FOREIGN KEY ("hero_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "newsletter_campaigns_status_idx" ON "newsletter_campaigns" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_links_uq" ON "newsletter_links" USING btree ("campaign_id","url");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_recipients_person_uq" ON "newsletter_recipients" USING btree ("campaign_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_recipients_email_uq" ON "newsletter_recipients" USING btree ("campaign_id",lower("email"));--> statement-breakpoint
CREATE INDEX "newsletter_recipients_queue_idx" ON "newsletter_recipients" USING btree ("next_attempt_at") WHERE status in ('queued', 'sending');--> statement-breakpoint
CREATE INDEX "newsletter_recipients_provider_idx" ON "newsletter_recipients" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "theme_events_enabled_idx" ON "theme_events" USING btree ("enabled");