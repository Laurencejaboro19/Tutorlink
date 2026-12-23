-- Automatic challenges have no author, so they must go before the column is required again.
DELETE FROM challenges WHERE creator_id IS NULL;
ALTER TABLE challenges ALTER COLUMN creator_id SET NOT NULL;
DROP INDEX IF EXISTS challenges_auto_uq;
ALTER TABLE challenges DROP COLUMN IF EXISTS official, DROP COLUMN IF EXISTS difficulty;
DROP INDEX IF EXISTS notifications_push_queue_idx;
ALTER TABLE notifications DROP COLUMN IF EXISTS push_status, DROP COLUMN IF EXISTS push_attempts, DROP COLUMN IF EXISTS pushed_at;
ALTER TABLE users DROP COLUMN IF EXISTS push_prefs;
DROP TABLE IF EXISTS user_achievements, reward_redemptions, reward_items, streak_protection_entries, streak_states, activity_days, activity_events, approved_activities, game_sessions, learning_profiles, plan_entitlements, push_subscriptions, question_bank, engagement_milestones, achievement_badges;
-- Postgres cannot remove an enum value: credit_type keeps streak_reward and reward_redemption, and credit_entries keeps its rows.
