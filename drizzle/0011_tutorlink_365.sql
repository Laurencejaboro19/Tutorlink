ALTER TYPE "public"."credit_type" ADD VALUE 'streak_reward';--> statement-breakpoint
ALTER TYPE "public"."credit_type" ADD VALUE 'reward_redemption';--> statement-breakpoint
CREATE TABLE "achievement_badges" (
	"key" varchar(40) PRIMARY KEY NOT NULL,
	"name" varchar(60) NOT NULL,
	"description" varchar(200) NOT NULL,
	"icon" varchar(20) DEFAULT 'star' NOT NULL,
	"tone" varchar(12) DEFAULT 'brand' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activity_days" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"kind" varchar(10) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_days_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "activity_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"kind" varchar(12) NOT NULL,
	"ref_id" uuid NOT NULL,
	"label" varchar(160) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "approved_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(140) NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"opens_on" date NOT NULL,
	"closes_on" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approved_activities_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "engagement_milestones" (
	"days" integer PRIMARY KEY NOT NULL,
	"title" varchar(60) NOT NULL,
	"reward_ngn" numeric(12, 2) DEFAULT '0' NOT NULL,
	"protection_tokens" smallint DEFAULT 0 NOT NULL,
	"badge_key" varchar(40),
	"active" boolean DEFAULT true NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game" varchar(30) NOT NULL,
	"level" varchar(20) NOT NULL,
	"items" jsonb NOT NULL,
	"day" date NOT NULL,
	"score" smallint,
	"max_score" smallint NOT NULL,
	"qualified" boolean DEFAULT false NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "learning_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"level" "academic_level",
	"interests" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"visibility" varchar(6) DEFAULT 'name' NOT NULL,
	"alias" varchar(24) NOT NULL,
	"show_achievements" boolean DEFAULT true NOT NULL,
	"handle" varchar(24) NOT NULL,
	"morning_reminder" boolean DEFAULT true NOT NULL,
	"evening_reminder" boolean DEFAULT true NOT NULL,
	"morning_hour" smallint,
	"evening_hour" smallint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learning_profiles_handle_unique" UNIQUE("handle")
);
--> statement-breakpoint
CREATE TABLE "plan_entitlements" (
	"plan_code" "plan_code" NOT NULL,
	"feature" varchar(40) NOT NULL,
	"allowed" boolean DEFAULT false NOT NULL,
	"monthly_limit" integer,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_entitlements_plan_code_feature_pk" PRIMARY KEY("plan_code","feature")
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" varchar(120) NOT NULL,
	"auth" varchar(60) NOT NULL,
	"device" varchar(120),
	"failures" smallint DEFAULT 0 NOT NULL,
	"last_ok_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "question_bank" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(40) NOT NULL,
	"level" "academic_level" NOT NULL,
	"topic" varchar(40) NOT NULL,
	"difficulty" varchar(10) DEFAULT 'medium' NOT NULL,
	"prompt" text NOT NULL,
	"options" jsonb NOT NULL,
	"correct_key" varchar(8) NOT NULL,
	"explanation" text,
	"active" boolean DEFAULT true NOT NULL,
	"last_used_on" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_bank_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "reward_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(40) NOT NULL,
	"kind" varchar(14) NOT NULL,
	"name" varchar(80) NOT NULL,
	"description" varchar(400) NOT NULL,
	"cost_ngn" numeric(12, 2) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"per_user_limit" smallint DEFAULT 1 NOT NULL,
	"stock" integer,
	"active" boolean DEFAULT true NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reward_items_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "reward_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"cost_ngn" numeric(12, 2) NOT NULL,
	"status" varchar(10) NOT NULL,
	"idempotency_key" varchar(80) NOT NULL,
	"note" varchar(300),
	"handled_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "streak_protection_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"delta" smallint NOT NULL,
	"reason" varchar(20) NOT NULL,
	"day" date,
	"note" varchar(200),
	"idempotency_key" varchar(120) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "streak_states" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"current" integer DEFAULT 0 NOT NULL,
	"longest" integer DEFAULT 0 NOT NULL,
	"total_days" integer DEFAULT 0 NOT NULL,
	"last_day" date,
	"protection_tokens" integer DEFAULT 0 NOT NULL,
	"auto_protect" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_achievements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"milestone_days" integer,
	"badge_key" varchar(40),
	"title" varchar(60) NOT NULL,
	"reward_ngn" numeric(12, 2) DEFAULT '0' NOT NULL,
	"tokens" smallint DEFAULT 0 NOT NULL,
	"awarded_by" uuid,
	"achieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"celebrated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "challenges" ALTER COLUMN "creator_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "challenges" ADD COLUMN "official" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "challenges" ADD COLUMN "difficulty" varchar(10) DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "push_status" "email_status";--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "push_attempts" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "pushed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "push_prefs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "activity_days" ADD CONSTRAINT "activity_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_milestones" ADD CONSTRAINT "engagement_milestones_badge_key_achievement_badges_key_fk" FOREIGN KEY ("badge_key") REFERENCES "public"."achievement_badges"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_profiles" ADD CONSTRAINT "learning_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_redemptions" ADD CONSTRAINT "reward_redemptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_redemptions" ADD CONSTRAINT "reward_redemptions_item_id_reward_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."reward_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "streak_protection_entries" ADD CONSTRAINT "streak_protection_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "streak_states" ADD CONSTRAINT "streak_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_achievements" ADD CONSTRAINT "user_achievements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_achievements" ADD CONSTRAINT "user_achievements_badge_key_achievement_badges_key_fk" FOREIGN KEY ("badge_key") REFERENCES "public"."achievement_badges"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_days_day_idx" ON "activity_days" USING btree ("day");--> statement-breakpoint
CREATE UNIQUE INDEX "activity_events_uq" ON "activity_events" USING btree ("user_id","kind","ref_id");--> statement-breakpoint
CREATE INDEX "activity_events_day_idx" ON "activity_events" USING btree ("day","user_id");--> statement-breakpoint
CREATE INDEX "game_sessions_user_idx" ON "game_sessions" USING btree ("user_id","day","game");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "push_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "question_bank_pick_idx" ON "question_bank" USING btree ("level","active","last_used_on");--> statement-breakpoint
CREATE UNIQUE INDEX "reward_redemptions_idem_uq" ON "reward_redemptions" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "reward_redemptions_user_idx" ON "reward_redemptions" USING btree ("user_id","item_id");--> statement-breakpoint
CREATE INDEX "reward_redemptions_status_idx" ON "reward_redemptions" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "streak_protection_idem_uq" ON "streak_protection_entries" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "streak_protection_user_idx" ON "streak_protection_entries" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_achievements_milestone_uq" ON "user_achievements" USING btree ("user_id","milestone_days");--> statement-breakpoint
CREATE UNIQUE INDEX "user_achievements_badge_uq" ON "user_achievements" USING btree ("user_id","badge_key");--> statement-breakpoint
CREATE UNIQUE INDEX "challenges_auto_uq" ON "challenges" USING btree ("level","scheduled_for") WHERE creator_id is null;--> statement-breakpoint
CREATE INDEX "notifications_push_queue_idx" ON "notifications" USING btree ("created_at") WHERE push_status = 'queued';