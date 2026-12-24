import type { Pool } from "pg";

/**
 * Row Level Security.
 *
 * Every table has RLS switched on, so any database role other than the owner sees nothing
 * unless a policy says otherwise. The app connects as the owner (which Postgres exempts) and
 * does its own checks, but reads of private data go through `asMember` (db/member.ts), which
 * switches to the restricted role `tutorlink_member` for that transaction. There the policies
 * below apply, so even a query that forgot its "where user_id = …" returns only that person's
 * rows. The role cannot write anything and cannot log in.
 *
 * Runs after migrations on every deploy; safe to repeat.
 */
export const MEMBER_ROLE = "tutorlink_member";

/** Table → which rows a person may read. `me()` is the signed-in person set for the transaction. */
export const MEMBER_POLICIES: Record<string, string> = {
  notifications: "user_id = tl_me()",
  verification_profiles: "user_id = tl_me()",
  verification_events: "user_id = tl_me()",
  verification_requests: "user_id = tl_me()",
  guardian_consents: "guardian_id = tl_me()",
  documents: "owner_id = tl_me()",
  payments: "user_id = tl_me()",
  refunds: "requested_by = tl_me()",
  credit_entries: "user_id = tl_me()",
  bookings: "student_id = tl_me() or tutor_id = tl_me()",
  subscriptions: "tutor_id = tl_me()",
  payouts: "tutor_id = tl_me()",
  ledger_entries: "tutor_id = tl_me()",
  tutor_bank_accounts: "tutor_id = tl_me()",
  conversations: "tutor_id = tl_me() or client_id = tl_me()",
  messages: "exists (select 1 from conversations c where c.id = conversation_id)",
  price_offers: "exists (select 1 from conversations c where c.id = conversation_id)",
  learner_guardians: "guardian_id = tl_me()",
  attempts: "user_id = tl_me()",
  support_tickets: "user_id = tl_me()",
  support_messages: "not internal and exists (select 1 from support_tickets t where t.id = ticket_id)",
  // TutorLink 365
  activity_days: "user_id = tl_me()",
  activity_events: "user_id = tl_me()",
  streak_states: "user_id = tl_me()",
  streak_protection_entries: "user_id = tl_me()",
  user_achievements: "user_id = tl_me()",
  reward_redemptions: "user_id = tl_me()",
  game_sessions: "user_id = tl_me()",
  push_subscriptions: "user_id = tl_me()",
  // Marketplace
  product_orders: "buyer_id = tl_me() or seller_id = tl_me()",
  product_deliveries: "exists (select 1 from product_orders o where o.id = order_id)",
  product_downloads: "user_id = tl_me()",
  copyright_claims: "reporter_id = tl_me()",
  account_requests: "user_id = tl_me()",
};

/** Public catalogue tables a member query may join to. */
const MEMBER_LOOKUPS = ["subjects", "exams", "states", "lgas", "cities", "education_levels", "course_categories", "achievement_badges", "engagement_milestones", "reward_items", "product_categories"];

export async function applyRowSecurity(pool: Pick<Pool, "query">): Promise<{ tables: number; policies: number }> {
  await pool.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname = '${MEMBER_ROLE}') then
      begin create role ${MEMBER_ROLE} nologin; exception when duplicate_object or unique_violation then null; end;
    end if;
  end $$`);
  await pool.query(`grant ${MEMBER_ROLE} to current_user with set true`).catch(async () => pool.query(`grant ${MEMBER_ROLE} to current_user`));
  await pool.query(`grant usage on schema public to ${MEMBER_ROLE}`);
  await pool.query(`create or replace function tl_me() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$`);
  const { rows } = await pool.query<{ t: string; rls: boolean }>(`select c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
  const have = new Set(rows.map((r) => r.t));
  for (const r of rows) if (!r.rls) await pool.query(`alter table public."${r.t}" enable row level security`);
  let policies = 0;
  for (const [t, using] of Object.entries(MEMBER_POLICIES)) {
    if (!have.has(t)) continue;
    await pool.query(`drop policy if exists tl_member_read on public."${t}"`);
    await pool.query(`create policy tl_member_read on public."${t}" for select to ${MEMBER_ROLE} using (${using})`);
    await pool.query(`grant select on public."${t}" to ${MEMBER_ROLE}`);
    policies++;
  }
  for (const t of MEMBER_LOOKUPS) {
    if (!have.has(t)) continue;
    await pool.query(`drop policy if exists tl_member_read on public."${t}"`);
    await pool.query(`create policy tl_member_read on public."${t}" for select to ${MEMBER_ROLE} using (true)`);
    await pool.query(`grant select on public."${t}" to ${MEMBER_ROLE}`);
  }
  return { tables: rows.length, policies };
}
