import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePermission, type AdminActor } from "@/server/admin";
import { coursePopularity } from "@/server/catalogue";
import { chatStats } from "@/server/chat";
import { supportStats } from "@/server/support";

/**
 * Platform analytics for admins with analytics.view. Every figure is a plain count or sum
 * from the database; nothing is estimated. Money is only included for finance.payments or
 * analytics.view holders (the same rule as the admin overview).
 */

type Row = Record<string, number | string | null>;

async function one<T extends Row>(q: ReturnType<typeof sql>): Promise<T> {
  const r = await db.execute(q);
  return r.rows[0] as T;
}

export async function analyticsSummary(actor: AdminActor, days = 30) {
  requirePermission(actor, "analytics.view");
  const d = Math.max(1, Math.min(365, Math.floor(days)));
  const people = await one<{ users: number; students: number; tutors: number; guardians: number; wards: number; listed_tutors: number; new_users: number; new_tutors: number }>(sql`
    select
      (select count(*)::int from users where deleted_at is null) as users,
      (select count(*)::int from users where deleted_at is null and is_student) as students,
      (select count(*)::int from users where deleted_at is null and is_tutor) as tutors,
      (select count(*)::int from users where deleted_at is null and is_guardian) as guardians,
      (select count(*)::int from learners where kind = 'ward' and status <> 'closed') as wards,
      (select count(*)::int from tutor_profiles where is_listed) as listed_tutors,
      (select count(*)::int from users where created_at > now() - make_interval(days => ${d})) as new_users,
      (select count(*)::int from users where is_tutor and created_at > now() - make_interval(days => ${d})) as new_tutors`);
  const active = await one<{ dau: number; wau: number; mau: number }>(sql`
    select
      (select count(distinct user_id)::int from sessions where last_used_at > now() - interval '1 day') as dau,
      (select count(distinct user_id)::int from sessions where last_used_at > now() - interval '7 days') as wau,
      (select count(distinct user_id)::int from sessions where last_used_at > now() - interval '30 days') as mau`);
  const bookings = await one<{ created: number; confirmed: number; completed: number; cancelled: number; gmv: string; commission: string }>(sql`
    select
      count(*)::int as created,
      count(*) filter (where status in ('confirmed','completed'))::int as confirmed,
      count(*) filter (where status = 'completed')::int as completed,
      count(*) filter (where status::text like 'cancelled%')::int as cancelled,
      coalesce(sum(price_ngn) filter (where status in ('confirmed','completed')), 0)::text as gmv,
      coalesce(sum(commission_ngn) filter (where status in ('confirmed','completed')), 0)::text as commission
    from bookings where created_at > now() - make_interval(days => ${d})`);
  const payments = await one<{ successful: number; failed: number; collected: string; subscriptions: string }>(sql`
    select
      count(*) filter (where status = 'successful')::int as successful,
      count(*) filter (where status = 'failed')::int as failed,
      coalesce(sum(amount_ngn) filter (where status = 'successful'), 0)::text as collected,
      coalesce(sum(amount_ngn) filter (where status = 'successful' and purpose::text like 'subscription%'), 0)::text as subscriptions
    from payments where created_at > now() - make_interval(days => ${d})`);
  const premium = await one<{ active_premium: number }>(sql`select count(distinct tutor_id)::int as active_premium from subscriptions where status = 'active' and ends_at > now()`);
  const verification = await one<{ submitted: number; verified: number; rejected: number; open: number; oldest_open_hours: number | null }>(sql`
    select
      count(*) filter (where submitted_at > now() - make_interval(days => ${d}))::int as submitted,
      count(*) filter (where status = 'verified' and decided_at > now() - make_interval(days => ${d}))::int as verified,
      count(*) filter (where status = 'rejected' and decided_at > now() - make_interval(days => ${d}))::int as rejected,
      count(*) filter (where status in ('under_review','processing'))::int as open,
      extract(epoch from now() - min(submitted_at) filter (where status in ('under_review','processing'))) / 3600 as oldest_open_hours
    from verification_requests where submitted_at is not null`);
  const signups = await db.execute(sql`
    select to_char(day, 'YYYY-MM-DD') as day,
      (select count(*)::int from users u where u.created_at >= day and u.created_at < day + interval '1 day') as users,
      (select count(*)::int from bookings b where b.created_at >= day and b.created_at < day + interval '1 day') as bookings
    from generate_series(date_trunc('day', now()) - make_interval(days => ${Math.min(d, 60) - 1}), date_trunc('day', now()), interval '1 day') as day
    order by day`);
  const [courses, chat, support] = await Promise.all([coursePopularity(10), chatStats(), supportStats()]);
  return {
    days: d,
    people,
    active,
    bookings: { ...bookings, conversionPct: bookings.created ? Math.round((bookings.confirmed / bookings.created) * 100) : null },
    payments,
    premium,
    verification,
    daily: signups.rows as { day: string; users: number; bookings: number }[],
    courses,
    chat,
    support,
  };
}

export type AnalyticsSummary = Awaited<ReturnType<typeof analyticsSummary>>;

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Neutralise spreadsheet formulas and quote everything.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function analyticsCsv(a: AnalyticsSummary, includeMoney: boolean): string {
  const lines: [string, string, unknown][] = [
    ["period_days", "", a.days],
    ["people", "users", a.people.users],
    ["people", "students", a.people.students],
    ["people", "tutors", a.people.tutors],
    ["people", "listed_tutors", a.people.listed_tutors],
    ["people", "guardians", a.people.guardians],
    ["people", "wards", a.people.wards],
    ["people", "new_users", a.people.new_users],
    ["people", "new_tutors", a.people.new_tutors],
    ["activity", "dau", a.active.dau],
    ["activity", "wau", a.active.wau],
    ["activity", "mau", a.active.mau],
    ["bookings", "created", a.bookings.created],
    ["bookings", "confirmed_or_completed", a.bookings.confirmed],
    ["bookings", "completed", a.bookings.completed],
    ["bookings", "cancelled", a.bookings.cancelled],
    ["bookings", "conversion_pct", a.bookings.conversionPct],
    ["payments", "successful", a.payments.successful],
    ["payments", "failed", a.payments.failed],
    ["premium", "active_premium_tutors", a.premium.active_premium],
    ["verification", "submitted", a.verification.submitted],
    ["verification", "verified", a.verification.verified],
    ["verification", "rejected", a.verification.rejected],
    ["verification", "open", a.verification.open],
    ["chat", "conversations", a.chat.conversations],
    ["chat", "messages_7d", a.chat.messages7d],
    ["chat", "offers_7d", a.chat.offers7d],
    ["chat", "offers_accepted_7d", a.chat.accepted7d],
    ["support", "open", a.support.open],
    ["support", "resolved_7d", a.support.resolved7d],
  ];
  if (includeMoney) {
    lines.push(["money_ngn", "booking_value", a.bookings.gmv], ["money_ngn", "commission", a.bookings.commission], ["money_ngn", "collected", a.payments.collected], ["money_ngn", "subscriptions", a.payments.subscriptions]);
  }
  for (const c of a.courses) lines.push(["course_popularity", c.name, `${c.tutors} tutors / ${c.bookings} bookings`]);
  for (const day of a.daily) lines.push(["daily", day.day, `${day.users} signups / ${day.bookings} bookings`]);
  return ["section,metric,value", ...lines.map((l) => l.map(csvCell).join(","))].join("\n") + "\n";
}
