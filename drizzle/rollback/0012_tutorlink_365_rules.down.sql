DROP TRIGGER IF EXISTS tl_challenges_author ON challenges;
DROP TRIGGER IF EXISTS tl_credit_ledger ON credit_entries;
DROP TRIGGER IF EXISTS tl_protection_append ON streak_protection_entries;
DROP FUNCTION IF EXISTS tl_guard_challenge(), tl_guard_credit(), tl_plan_allows(uuid, text), tl_current_plan(uuid), tl_public_name(uuid);
ALTER TABLE challenges DROP CONSTRAINT IF EXISTS challenges_author_ck, DROP CONSTRAINT IF EXISTS challenges_difficulty_ck;
