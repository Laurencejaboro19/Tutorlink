-- Central verification: default rules, carry-over of people already checked, and database
-- guards that refuse privileged writes for unverified people even if the app code is bypassed.
-- Undo with drizzle/rollback/0010_verification_guards.down.sql.

INSERT INTO "verification_role_requirements" ("role", "component", "required") VALUES
  ('tutor', 'email', true), ('tutor', 'phone', false), ('tutor', 'identity', true), ('tutor', 'liveness', true), ('tutor', 'qualification', true), ('tutor', 'admin_approval', true),
  ('student', 'email', true), ('student', 'phone', false), ('student', 'identity', true), ('student', 'liveness', false), ('student', 'admin_approval', true),
  ('guardian', 'email', true), ('guardian', 'phone', false), ('guardian', 'identity', true), ('guardian', 'liveness', true), ('guardian', 'admin_approval', true)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "verification_feature_rules" ("feature", "requirement") VALUES
  ('tutor.full_profile', 'actor'),
  ('tutor.availability_view', 'actor'),
  ('package.select_plan', 'actor'),
  ('package.publish', 'actor'),
  ('availability.activate', 'actor'),
  ('booking.create', 'both'),
  ('chat.open', 'both'),
  ('offer.negotiate', 'both'),
  ('marketplace.buy', 'actor'),
  ('marketplace.sell', 'actor'),
  ('challenge.create', 'actor')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Tutors an admin had already fully checked keep their standing; everyone else starts fresh.
INSERT INTO "verification_profiles" ("user_id", "role", "status", "approved_at", "expires_at", "reason")
SELECT "user_id", 'tutor', 'approved', now(), now() + interval '2 years', NULL FROM "tutor_profiles" WHERE "identity_status" = 'verified' AND "qualification_status" = 'verified'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_feature_requirement(f text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT requirement FROM verification_feature_rules WHERE feature = f), 'actor');
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_is_verified(uid uuid, VARIADIC roles verify_role[]) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM verification_profiles
    WHERE user_id = uid AND role = ANY (roles) AND status = 'approved' AND (expires_at IS NULL OR expires_at > now())
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_refuse(msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%', msg USING ERRCODE = 'TLV01';
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_booking() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE req text := tl_feature_requirement('booking.create');
BEGIN
  IF req = 'none' THEN RETURN NEW; END IF;
  -- Moving a session that already exists between the same two people is not a new engagement.
  IF NEW.rescheduled_from_id IS NOT NULL AND EXISTS (SELECT 1 FROM bookings b WHERE b.id = NEW.rescheduled_from_id AND b.student_id = NEW.student_id AND b.tutor_id = NEW.tutor_id) THEN RETURN NEW; END IF;
  IF NEW.learner_id IS NOT NULL AND EXISTS (SELECT 1 FROM learners WHERE id = NEW.learner_id AND kind = 'ward') THEN
    IF NOT tl_is_verified(NEW.student_id, 'guardian') THEN PERFORM tl_refuse('Verify as a parent or guardian before booking for a learner.'); END IF;
  ELSIF NOT tl_is_verified(NEW.student_id, 'student', 'guardian') THEN
    PERFORM tl_refuse('Complete your verification before booking a tutor.');
  END IF;
  IF req = 'both' AND NOT tl_is_verified(NEW.tutor_id, 'tutor') THEN PERFORM tl_refuse('This tutor is not verified for bookings right now.'); END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_bookings_verified BEFORE INSERT ON "bookings" FOR EACH ROW EXECUTE FUNCTION tl_guard_booking();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_package() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status <> 'published') AND tl_feature_requirement('package.publish') <> 'none' AND NOT tl_is_verified(NEW.tutor_id, 'tutor') THEN
    PERFORM tl_refuse('Complete your tutor verification before publishing a package.');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_packages_verified BEFORE INSERT OR UPDATE OF "status" ON "packages" FOR EACH ROW EXECUTE FUNCTION tl_guard_package();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_listing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_listed AND (TG_OP = 'INSERT' OR NOT OLD.is_listed) AND tl_feature_requirement('package.publish') <> 'none' AND NOT tl_is_verified(NEW.user_id, 'tutor') THEN
    PERFORM tl_refuse('Complete your tutor verification before listing your profile.');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_listing_verified BEFORE INSERT OR UPDATE OF "is_listed" ON "tutor_profiles" FOR EACH ROW EXECUTE FUNCTION tl_guard_listing();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_availability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF tl_feature_requirement('availability.activate') <> 'none' AND NOT tl_is_verified(NEW.tutor_id, 'tutor') THEN
    PERFORM tl_refuse('Complete your tutor verification before opening availability.');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_availability_verified BEFORE INSERT ON "tutor_availability" FOR EACH ROW EXECUTE FUNCTION tl_guard_availability();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_conversation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE req text := tl_feature_requirement('chat.open');
BEGIN
  IF req = 'none' THEN RETURN NEW; END IF;
  IF NEW.learner_key <> 'self' THEN
    IF NOT tl_is_verified(NEW.client_id, 'guardian') THEN PERFORM tl_refuse('Verify as a parent or guardian before messaging a tutor.'); END IF;
  ELSIF NOT tl_is_verified(NEW.client_id, 'student', 'guardian') THEN
    PERFORM tl_refuse('Complete your verification before messaging a tutor.');
  END IF;
  IF req = 'both' AND NOT tl_is_verified(NEW.tutor_id, 'tutor') THEN PERFORM tl_refuse('This tutor is not verified for messages right now.'); END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_conversations_verified BEFORE INSERT ON "conversations" FOR EACH ROW EXECUTE FUNCTION tl_guard_conversation();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_offer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE req text := tl_feature_requirement('offer.negotiate'); c record; actor_ok boolean; other_ok boolean;
BEGIN
  IF req = 'none' THEN RETURN NEW; END IF;
  SELECT tutor_id, client_id, learner_key INTO c FROM conversations WHERE id = NEW.conversation_id;
  actor_ok := CASE WHEN c.learner_key <> 'self' THEN tl_is_verified(c.client_id, 'guardian') ELSE tl_is_verified(c.client_id, 'student', 'guardian') END;
  other_ok := tl_is_verified(c.tutor_id, 'tutor');
  IF NEW.proposed_by = c.tutor_id THEN
    IF NOT other_ok OR (req = 'both' AND NOT actor_ok) THEN PERFORM tl_refuse('Both sides must be verified before agreeing a price.'); END IF;
  ELSIF NOT actor_ok OR (req = 'both' AND NOT other_ok) THEN
    PERFORM tl_refuse('Both sides must be verified before agreeing a price.');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_offers_verified BEFORE INSERT ON "price_offers" FOR EACH ROW EXECUTE FUNCTION tl_guard_offer();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tl_guard_subscription() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source = 'paid' AND tl_feature_requirement('package.select_plan') <> 'none' AND NOT tl_is_verified(NEW.tutor_id, 'tutor') THEN
    PERFORM tl_refuse('Complete your tutor verification before choosing a paid plan.');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_subscriptions_verified BEFORE INSERT ON "subscriptions" FOR EACH ROW EXECUTE FUNCTION tl_guard_subscription();
--> statement-breakpoint
-- History is append-only.
CREATE OR REPLACE FUNCTION tl_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF; -- cascade when an account row is removed
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
--> statement-breakpoint
CREATE TRIGGER tl_verification_events_append BEFORE UPDATE OR DELETE ON "verification_events" FOR EACH ROW EXECUTE FUNCTION tl_append_only();
