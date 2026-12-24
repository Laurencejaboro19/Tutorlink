import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { notify } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { addDays, formatDateTime, formatTime, platformDay, platformDayStart } from "@/lib/time";

/**
 * Streak reminders, at most two a day. Each person's hour is read in their own timezone, while
 * the learning day itself is the platform day. Morning: anyone who learned in the last two
 * weeks and has not yet today. Evening: only when a running streak would end tonight. The
 * notification's dedupe key makes a second one for the same day impossible.
 */
export const MORNING = { title: "Good morning!", body: "Your TutorLink streak is waiting. Complete today's challenge and keep your learning momentum going." };
export const EVENING = { title: "Your streak is almost at risk!", body: "You haven't completed today's learning activity. Don't let your progress stop here." };

export async function sendStreakReminders(now = new Date()): Promise<{ morning: number; evening: number }> {
  const s = await getSettings(["engagement.reminders_enabled", "engagement.morning_hour", "engagement.evening_hour"]);
  if (!s["engagement.reminders_enabled"]) return { morning: 0, evening: 0 };
  const today = platformDay(now);
  const yesterday = platformDay(addDays(platformDayStart(today), -1));
  const recent = platformDay(addDays(platformDayStart(today), -14));
  const { rows } = await db.execute<{ id: string; which: "morning" | "evening" }>(sql`
    with people as (
      select u.id, extract(hour from (${now.toISOString()}::timestamptz at time zone case when exists (select 1 from pg_timezone_names z where z.name = u.timezone) then u.timezone else 'Africa/Lagos' end))::int as hour,
        coalesce(p.morning_reminder, true) as am_on, coalesce(p.evening_reminder, true) as pm_on,
        coalesce(p.morning_hour, ${s["engagement.morning_hour"]}::int) as am, coalesce(p.evening_hour, ${s["engagement.evening_hour"]}::int) as pm,
        t.last_day, t.current
      from streak_states t join users u on u.id = t.user_id left join learning_profiles p on p.user_id = u.id
      where t.last_day between ${recent} and ${yesterday} and u.status = 'active' and u.deleted_at is null and u.deactivated_at is null and u.is_student
    ), due as (
      select id, 'evening' as which from people where pm_on and hour >= pm and hour < pm + 3 and last_day = ${yesterday} and current > 0
      union all
      select id, 'morning' from people where am_on and hour >= am and hour < am + 3
    )
    select id, which from due where not exists (select 1 from notifications n where n.dedupe_key = 'streak:' || due.which || ':' || due.id || ':' || ${today}::text)
    limit 5000`);
  const out = { morning: 0, evening: 0 };
  for (const r of rows) {
    const text = r.which === "morning" ? MORNING : EVENING;
    await notify({ userId: r.id, type: `streak.${r.which}`, ...text, href: "/dashboard/365", dedupeKey: `streak:${r.which}:${r.id}:${today}` });
    out[r.which]++;
  }
  return out;
}

/**
 * Two notes before a confirmed session, to both sides: about a day ahead, and in the last hour.
 * The time is written in each person's own zone. A moved session gets fresh reminders.
 */
export async function sendSessionReminders(now = new Date()) {
  const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();
  const { rows } = await db.execute<{ id: string; starts_at: Date; format: string; soon: boolean; user_id: string; tz: string; tutor: boolean; other: string }>(sql`
    select b.id, b.starts_at, b.format, b.starts_at <= ${at(1.1)}::timestamptz as soon, me.id as user_id, me.timezone as tz, me.id = b.tutor_id as tutor, coalesce(o.display_name, split_part(o.full_name, ' ', 1)) as other
    from bookings b
    join users me on me.id in (b.student_id, b.tutor_id)
    join users o on o.id = case when me.id = b.tutor_id then b.student_id else b.tutor_id end
    where b.status = 'confirmed' and b.starts_at > ${now.toISOString()}::timestamptz
      and (b.starts_at <= ${at(1.1)}::timestamptz or b.starts_at between ${at(22)}::timestamptz and ${at(24)}::timestamptz)
      and me.deleted_at is null and me.status = 'active'
    limit 5000`);
  for (const r of rows) {
    const starts = new Date(r.starts_at);
    const when = r.soon ? formatTime(starts, r.tz) : formatDateTime(starts, r.tz);
    await notify({
      userId: r.user_id,
      type: "booking.reminder",
      title: r.soon ? "Your session starts soon" : "Your session is tomorrow",
      body: `${r.format === "online" ? "Online" : "In person"} with ${r.other}, ${when}.`,
      href: `${r.tutor ? "/tutor" : "/dashboard"}/bookings/${r.id}`,
      dedupeKey: `session:${r.soon ? "hour" : "day"}:${r.id}:${r.user_id}:${starts.getTime()}`,
    });
  }
  return rows.length;
}
