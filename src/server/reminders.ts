import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { notify } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { addDays, platformDay, platformDayStart } from "@/lib/time";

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
      where t.last_day between ${recent} and ${yesterday} and u.status = 'active' and u.deleted_at is null and u.is_student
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
