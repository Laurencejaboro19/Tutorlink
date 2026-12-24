import "server-only";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { approvedActivities, challenges, rewardItems, streakStates, tutorProfiles, users } from "@/db/schema";
import { formatCredits, creditBalance } from "./credits";
import { firstName } from "@/lib/email-templates";
import { eventWindow, pickMoments } from "@/lib/moments";
import { SAMPLE, type DynamicData, type DynamicKey, type MergeValues } from "@/lib/newsletter-blocks";
import { formatDate, platformDay } from "@/lib/time";
import { themeEvents } from "@/db/schema";
import { formatNgn } from "@/lib/money";
import { board } from "./boards";
import { searchProducts } from "./products";
import { streakToday } from "./engagement";

/** Live content for newsletters. Only what is already public, or the reader's own. */
export async function mergeValues(userId: string | null): Promise<MergeValues> {
  if (!userId) return SAMPLE;
  const [u, s, credits] = await Promise.all([db.query.users.findFirst({ where: eq(users.id, userId), columns: { fullName: true, displayName: true } }), db.query.streakStates.findFirst({ where: eq(streakStates.userId, userId) }), creditBalance(userId)]);
  return { first_name: firstName(u ?? {}), streak: String(streakToday(s)), credits: formatCredits(credits) };
}

const shared = new Map<DynamicKey, { at: number; data: DynamicData[DynamicKey] }>();
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

async function load(key: DynamicKey): Promise<DynamicData[DynamicKey]> {
  const today = platformDay();
  if (key === "today_challenge") {
    const rows = await db.select({ id: challenges.id, title: challenges.title, day: challenges.scheduledFor, category: challenges.category }).from(challenges).where(and(eq(challenges.status, "published"), eq(challenges.scheduledFor, today))).orderBy(desc(challenges.official)).limit(5);
    return { heading: "Today's challenges", items: rows.map((r) => ({ title: r.title, note: r.category, href: `/challenges/${r.id}` })) };
  }
  if (key === "new_tutors") {
    const rows = await db.select({ id: users.id, name: users.displayName, full: users.fullName, headline: tutorProfiles.headline }).from(tutorProfiles).innerJoin(users, eq(users.id, tutorProfiles.userId)).where(and(eq(tutorProfiles.isListed, true), eq(users.status, "active"), isNull(users.deactivatedAt), gte(users.createdAt, daysAgo(45)))).orderBy(desc(users.createdAt)).limit(4);
    return { heading: "New tutors", items: rows.map((r) => ({ title: r.name ?? r.full.split(" ")[0], note: r.headline ?? undefined, href: `/tutors/${r.id}` })) };
  }
  if (key === "new_materials") {
    const { rows } = await searchProducts({ sort: "new" }, 4);
    return { heading: "New study materials", items: rows.map((r) => ({ title: r.title, note: `${r.origin === "original" ? "TutorLink Original" : `By ${r.seller}`}, ${Number(r.priceNgn) ? formatNgn(r.priceNgn) : "free"}`, href: `/materials/${r.id}` })) };
  }
  if (key === "opportunities") {
    const [items, acts] = await Promise.all([db.select().from(rewardItems).where(and(eq(rewardItems.kind, "opportunity"), eq(rewardItems.active, true))).orderBy(desc(rewardItems.createdAt)).limit(5), db.select().from(approvedActivities).where(and(eq(approvedActivities.active, true), gte(approvedActivities.closesOn, today))).orderBy(approvedActivities.opensOn).limit(5)]);
    return { heading: "Open now", items: [...items.map((i) => ({ title: i.name, note: `${i.description} (${formatCredits(i.costNgn)} credits)`, href: "/dashboard/credits" })), ...acts.map((a) => ({ title: a.title, note: `${formatDate(a.opensOn)} to ${formatDate(a.closesOn)}` }))] };
  }
  if (key === "leaderboard") {
    const rows = (await board("weekly", null)).slice(0, 5);
    return { heading: "Busiest learners this week", items: rows.map((r) => ({ title: `${r.rank}. ${r.name}`, note: `${r.value} activities` })) };
  }
  if (key === "moment") {
    const { primary } = pickMoments(await db.select().from(themeEvents).where(eq(themeEvents.enabled, true)));
    return primary && eventWindow(primary) ? { heading: primary.name, items: [{ title: primary.message }] } : undefined;
  }
  return undefined;
}

export async function dynamicData(keys: DynamicKey[], userId: string | null): Promise<DynamicData> {
  const out: DynamicData = {};
  for (const k of new Set(keys)) {
    if (k === "my_progress") {
      const v = await mergeValues(userId);
      const [{ days }] = userId ? (await db.execute<{ days: number }>(sql`select coalesce((select total_days from streak_states where user_id = ${userId}), 0)::int as days`)).rows : [{ days: 34 }];
      out[k] = { heading: "Your progress", items: [{ title: `${v.streak} day streak`, note: `${days} learning days in all, ${v.credits} credits to use`, href: "/dashboard/365" }] };
      continue;
    }
    const hit = shared.get(k);
    if (!hit || Date.now() - hit.at > 60_000) shared.set(k, { at: Date.now(), data: await load(k) });
    out[k] = shared.get(k)!.data;
  }
  return out;
}
