-- TutorLink 365: limits, guards and starting configuration (all of it editable by the Super Admin).
ALTER TABLE "streak_states" ADD CONSTRAINT "streak_states_sane" CHECK ("current" >= 0 AND "longest" >= "current" AND "total_days" >= 0 AND "protection_tokens" BETWEEN 0 AND 50);
--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_kind_ck" CHECK ("kind" IN ('challenge','game','lesson','approved'));
--> statement-breakpoint
ALTER TABLE "activity_days" ADD CONSTRAINT "activity_days_kind_ck" CHECK ("kind" IN ('active','protected'));
--> statement-breakpoint
ALTER TABLE "engagement_milestones" ADD CONSTRAINT "engagement_milestones_ck" CHECK ("days" BETWEEN 1 AND 3650 AND "reward_ngn" BETWEEN 0 AND 100000 AND "protection_tokens" BETWEEN 0 AND 5);
--> statement-breakpoint
ALTER TABLE "reward_items" ADD CONSTRAINT "reward_items_ck" CHECK ("cost_ngn" > 0 AND ("stock" IS NULL OR "stock" >= 0) AND "per_user_limit" >= 1 AND "kind" IN ('game','protection','resource','opportunity'));
--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_author_ck" CHECK ("creator_id" IS NOT NULL OR "official");
--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_difficulty_ck" CHECK ("difficulty" IN ('easy','medium','hard'));
--> statement-breakpoint
ALTER TABLE "learning_profiles" ADD CONSTRAINT "learning_profiles_ck" CHECK (("morning_hour" IS NULL OR "morning_hour" BETWEEN 4 AND 12) AND ("evening_hour" IS NULL OR "evening_hour" BETWEEN 13 AND 23) AND "visibility" IN ('name','alias','hidden'));
--> statement-breakpoint
UPDATE "challenges" c SET "official" = true FROM "users" u WHERE u.id = c.creator_id AND u.admin_role IS NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_current_plan(uid uuid) RETURNS plan_code LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT plan_code FROM subscriptions WHERE tutor_id = uid AND status = 'active' AND starts_at <= now() AND ends_at > now() ORDER BY plan_code DESC LIMIT 1), 'free'::plan_code);
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_plan_allows(uid uuid, f text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT allowed FROM plan_entitlements WHERE plan_code = tl_current_plan(uid) AND feature = f), false);
$$;
--> statement-breakpoint
-- Free tutors can never create, edit, publish or manage a learning challenge, however the row is written.
CREATE OR REPLACE FUNCTION tl_guard_challenge() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE content_changed boolean; staff boolean := coalesce(current_setting('app.staff_edit', true), '') = '1';
BEGIN
  IF NEW.official THEN
    IF NEW.creator_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.creator_id AND admin_role IS NOT NULL) AND (TG_OP = 'INSERT' OR NOT OLD.official) THEN
      PERFORM tl_refuse('Only TutorLink-NG staff can publish an official challenge.');
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    content_changed := true;
  ELSE
    content_changed := (NEW.title, NEW.description, NEW.category, NEW.subject_id, NEW.level, NEW.exam_id, NEW.scheduled_for, NEW.time_limit_seconds, NEW.max_attempts, NEW.difficulty)
      IS DISTINCT FROM (OLD.title, OLD.description, OLD.category, OLD.subject_id, OLD.level, OLD.exam_id, OLD.scheduled_for, OLD.time_limit_seconds, OLD.max_attempts, OLD.difficulty);
  END IF;
  IF NOT staff AND (content_changed OR (NEW.status IN ('draft','in_review') AND NEW.status IS DISTINCT FROM OLD.status)) THEN
    IF NOT tl_plan_allows(NEW.creator_id, 'challenge.create') THEN PERFORM tl_refuse('Creating challenges is part of the paid tutor plans.'); END IF;
    IF tl_feature_requirement('challenge.create') <> 'none' AND NOT tl_is_verified(NEW.creator_id, 'tutor') THEN PERFORM tl_refuse('Complete your tutor verification before creating challenges.'); END IF;
  END IF;
  -- Every tutor challenge is approved by someone else on the staff before it is public.
  IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status <> 'published') THEN
    IF NEW.reviewed_by IS NULL OR NEW.reviewed_by = NEW.creator_id OR NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.reviewed_by AND admin_role IS NOT NULL) THEN
      PERFORM tl_refuse('A tutor challenge needs approval from TutorLink-NG before it is published.');
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_challenges_author BEFORE INSERT OR UPDATE ON "challenges" FOR EACH ROW EXECUTE FUNCTION tl_guard_challenge();
--> statement-breakpoint
-- The credit ledger: rows are never removed or rewritten (only a status may move), and spending can never exceed the balance.
CREATE OR REPLACE FUNCTION tl_guard_credit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bal numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'credit_entries is append-only';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.user_id, NEW.amount_ngn, NEW.type, NEW.source, NEW.idempotency_key, NEW.created_at) IS DISTINCT FROM (OLD.user_id, OLD.amount_ngn, OLD.type, OLD.source, OLD.idempotency_key, OLD.created_at) THEN
      RAISE EXCEPTION 'credit_entries is append-only';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.amount_ngn < 0 AND NEW.status = 'available' AND NEW.source IN ('booking','reward','product') THEN
    PERFORM pg_advisory_xact_lock(hashtext('credits:' || NEW.user_id::text));
    SELECT coalesce(sum(amount_ngn), 0) INTO bal FROM credit_entries WHERE user_id = NEW.user_id AND status = 'available';
    IF bal + NEW.amount_ngn < 0 THEN PERFORM tl_refuse('You do not have enough credits for that.'); END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_credit_ledger BEFORE INSERT OR UPDATE OR DELETE ON "credit_entries" FOR EACH ROW EXECUTE FUNCTION tl_guard_credit();
--> statement-breakpoint
CREATE TRIGGER tl_protection_append BEFORE UPDATE OR DELETE ON "streak_protection_entries" FOR EACH ROW EXECUTE FUNCTION tl_append_only();
--> statement-breakpoint
-- The name shown on public boards. People under 18 are always shown under their nickname.
CREATE OR REPLACE FUNCTION tl_public_name(uid uuid) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN coalesce(p.visibility, 'name') = 'name' AND NOT EXISTS (SELECT 1 FROM learners l WHERE l.user_id = uid AND l.date_of_birth > (now() - interval '18 years')::date)
      THEN coalesce(u.display_name, split_part(u.full_name, ' ', 1))
    ELSE coalesce(p.alias, 'Learner ' || upper(substr(md5(uid::text), 1, 5)))
  END FROM users u LEFT JOIN learning_profiles p ON p.user_id = u.id WHERE u.id = uid;
$$;
--> statement-breakpoint
INSERT INTO "plan_entitlements" ("plan_code","feature","allowed","monthly_limit") VALUES
 ('free','challenge.create',false,0),('premium','challenge.create',true,8),('premium_plus','challenge.create',true,30),
 ('free','marketplace.sell',false,0),('premium','marketplace.sell',false,0),('premium_plus','marketplace.sell',true,NULL)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "achievement_badges" ("key","name","description","icon","tone") VALUES
 ('getting_started','Getting Started','7 learning days in one streak.','spark','teal'),
 ('two_weeks','Two Weeks Strong','14 learning days in one streak.','book','teal'),
 ('consistency_champion','Consistency Champion','30 learning days in one streak.','trophy','brand'),
 ('sixty_scholar','Steady Scholar','60 learning days in one streak.','compass','brand'),
 ('century_scholar','Century Scholar','100 learning days in one streak.','medal','gold'),
 ('learning_enthusiast','Learning Enthusiast','200 learning days in one streak.','rocket','gold'),
 ('three_hundred','Three Hundred Club','300 learning days in one streak.','mountain','gold'),
 ('tutorlink_legend','TutorLink Legend','365 learning days in one streak.','crown','gold')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "engagement_milestones" ("days","title","reward_ngn","protection_tokens","badge_key") VALUES
 (7,'Getting Started',10,1,'getting_started'),(14,'Two Weeks Strong',20,0,'two_weeks'),(30,'Consistency Champion',50,1,'consistency_champion'),
 (60,'Steady Scholar',100,1,'sixty_scholar'),(100,'Century Scholar',250,1,'century_scholar'),(200,'Learning Enthusiast',500,1,'learning_enthusiast'),
 (300,'Three Hundred Club',750,1,'three_hundred'),(365,'TutorLink Legend',1500,2,'tutorlink_legend')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "reward_items" ("key","kind","name","description","cost_ngn","payload","per_user_limit") VALUES
 ('protection_token','protection','Streak protection token','Covers one missed day so your streak stays alive.',25,'{}',12),
 ('speed_round','game','Exam speed round','Unlock a fast mixed-subject game at your level, for good.',30,'{"game":"speed_round"}',1)
ON CONFLICT DO NOTHING;
