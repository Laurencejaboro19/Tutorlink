/**
 * Prints anonymous totals during a production build, so a release that changes access rules
 * can be judged against the accounts that already exist. Counts only: no names, emails or ids.
 * Never fails the build.
 */
import { pool } from "./index";

async function main() {
  const q = async (label: string, text: string) => {
    try {
      const { rows } = await pool.query(text);
      console.log(`[impact] ${label}: ${JSON.stringify(rows.length === 1 ? rows[0] : rows)}`);
    } catch (e) {
      console.log(`[impact] ${label}: not available (${e instanceof Error ? e.message : "error"})`);
    }
  };
  const live = "u.deleted_at is null and u.status = 'active'";
  await q("server", "select current_setting('server_version') as version, (select rolbypassrls from pg_roles where rolname = current_user) as bypass_rls, (select rolcreaterole from pg_roles where rolname = current_user) as create_role");
  await q("accounts", `select count(*)::int as active, count(*) filter (where onboarding_step = 'complete')::int as onboarded, count(*) filter (where is_student)::int as students, count(*) filter (where is_guardian)::int as guardians, count(*) filter (where is_tutor)::int as tutors, count(*) filter (where admin_role is not null)::int as admins, count(*) filter (where email_verified_at is not null)::int as email_verified from users u where ${live}`);
  await q("tutors", `select tp.identity_status::text as identity, tp.qualification_status::text as qualification, tp.is_listed as listed, count(*)::int as n from tutor_profiles tp join users u on u.id = tp.user_id where ${live} group by 1, 2, 3 order by 1, 2, 3`);
  await q("identity cases", "select kind::text, status::text, role_context, count(*)::int as n from verification_requests where submitted_at is not null group by 1, 2, 3 order by 1, 2, 3");
  await q("bookings", "select status::text, count(*)::int as n, count(*) filter (where starts_at > now())::int as upcoming from bookings group by 1 order by 1");
  await q("packages", "select status::text, count(*)::int as n from packages group by 1 order by 1");
  await q("plans", "select plan_code::text, count(distinct tutor_id)::int as tutors from subscriptions where status = 'active' and starts_at <= now() and ends_at > now() group by 1");
  await q("admin invitations", "select count(*) filter (where accepted_at is null and revoked_at is null and expires_at > now())::int as waiting, count(*) filter (where accepted_at is not null)::int as accepted from admin_invites");
  await q("other", "select (select count(*)::int from challenges) as challenges, (select count(*)::int from attempts) as attempts, (select count(*)::int from conversations) as conversations, (select count(*)::int from payments) as payments, (select count(*)::int from learners where kind = 'ward') as wards, (select count(*)::int from credit_entries) as credit_entries, (select count(*)::int from platform_settings) as overridden_settings");
  await pool.end();
}
main().catch((e) => {
  console.log("[impact] skipped:", e instanceof Error ? e.message : e);
});
