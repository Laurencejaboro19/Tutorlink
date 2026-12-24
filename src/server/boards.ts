import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { getSettings } from "@/lib/settings";
import { addDays, localParts, platformDay, platformDayStart } from "@/lib/time";
import { LEVEL_GROUPS, type LevelGroup } from "./engagement";

/**
 * Optional TutorLink 365 leaderboards. Names come from tl_public_name(): the display name for
 * adults who allow it, a nickname for everyone else and always for people under 18. Nobody's
 * city, school, photo or age is ever part of a row, and "hidden" people are left out.
 */
export const BOARDS = {
  streak: { label: "Longest streaks", unit: "days" },
  credits: { label: "Credits earned", unit: "credits" },
  challenges: { label: "Challenges completed", unit: "challenges" },
  weekly: { label: "This week's activities", unit: "activities" },
  monthly: { label: "This month's achievements", unit: "achievements" },
} as const;
export type BoardKey = keyof typeof BOARDS;
export type BoardRow = { rank: number; userId: string; name: string; value: number; handle: string | null };

const LEVEL_SQL = sql`case when p.level in ('postgraduate', 'professional') then 'adult' else coalesce(p.level::text, 'senior_secondary') end`;

export async function board(key: BoardKey, level: LevelGroup | null): Promise<BoardRow[]> {
  const s = await getSettings(["engagement.leaderboards_enabled", "engagement.leaderboard_size"]);
  if (!s["engagement.leaderboards_enabled"]) return [];
  const today = platformDay();
  const monday = platformDay(addDays(platformDayStart(today), -((localParts(new Date()).weekday + 6) % 7)));
  const month = platformDayStart(`${today.slice(0, 7)}-01`);
  const source: Record<BoardKey, SQL> = {
    streak: sql`select user_id, longest::numeric as v from streak_states where longest > 0`,
    credits: sql`select user_id, sum(amount_ngn) as v from credit_entries where status = 'available' and amount_ngn > 0 and type in ('streak_reward', 'challenge_reward', 'leaderboard_reward') group by user_id`,
    challenges: sql`select user_id, count(*)::numeric as v from activity_events where kind = 'challenge' group by user_id`,
    weekly: sql`select user_id, count(*)::numeric as v from activity_events where day >= ${monday} group by user_id`,
    monthly: sql`select user_id, count(*)::numeric as v from user_achievements where achieved_at >= ${month} group by user_id`,
  };
  const { rows } = await db.execute<{ rank: string; user_id: string; name: string; v: string; handle: string | null }>(sql`
    select rank() over (order by x.v desc) as rank, x.user_id, tl_public_name(x.user_id) as name, x.v, case when coalesce(p.show_achievements, false) then p.handle end as handle
    from (${source[key]}) x join users u on u.id = x.user_id left join learning_profiles p on p.user_id = x.user_id
    where u.status = 'active' and u.deleted_at is null and u.deactivated_at is null and u.is_student and coalesce(p.visibility, 'name') <> 'hidden'
      ${level && LEVEL_GROUPS.includes(level) ? sql`and ${LEVEL_SQL} = ${level}` : sql``}
    order by x.v desc, name asc limit ${Math.max(5, Math.min(200, s["engagement.leaderboard_size"]))}`);
  return rows.map((r) => ({ rank: Number(r.rank), userId: r.user_id, name: r.name, value: Number(r.v), handle: r.handle }));
}
