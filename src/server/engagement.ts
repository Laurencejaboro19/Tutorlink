import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { asMember } from "@/db/member";
import { achievementBadges, activityDays, activityEvents, approvedActivities, bookings, engagementMilestones, learners, learningProfiles, streakProtectionEntries, streakStates, userAchievements } from "@/db/schema";
import { keyedHash } from "@/lib/crypto";
import { compareNgn } from "@/lib/money";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { getSettings } from "@/lib/settings";
import { addDays, platformDay, platformDayStart } from "@/lib/time";
import { issueCredit } from "./credits";

/**
 * TutorLink 365: daily activity, streaks, protection and milestones.
 *
 * A day counts only when `recordActivity` is called by a service that has just verified a
 * finished learning activity: a graded challenge, a graded game round, a completed lesson, or
 * a staff-approved activity confirmed with its code. Opening the app never calls it.
 *
 * Everything for one person is serialised by an advisory lock, each activity has a unique
 * (user, kind, ref) row, and each milestone, credit and token has its own idempotency key, so
 * replays, double taps and races cannot count or pay twice. The streak day is the platform
 * day (Africa/Lagos) for everyone, so changing a timezone cannot create an extra day.
 */

export type StreakRow = typeof streakStates.$inferSelect;
export type Level = NonNullable<(typeof learningProfiles.$inferSelect)["level"]>;
/** Levels the daily challenge and boards are grouped by. */
export const LEVEL_GROUPS = ["primary", "junior_secondary", "senior_secondary", "tertiary", "adult"] as const;
export type LevelGroup = (typeof LEVEL_GROUPS)[number];
export const LEVEL_GROUP_LABEL: Record<LevelGroup, string> = { primary: "Primary", junior_secondary: "Junior secondary", senior_secondary: "Senior secondary", tertiary: "University and college", adult: "Adult and professional" };
export const levelGroup = (l: string | null | undefined): LevelGroup => (l === "postgraduate" || l === "professional" ? "adult" : (LEVEL_GROUPS as readonly string[]).includes(l ?? "") ? (l as LevelGroup) : "senior_secondary");

export const INTERESTS = ["Mathematics", "English", "Physics", "Chemistry", "Biology", "Geography", "Economics", "Computer science", "History and civics", "General knowledge"] as const;

const shift = (day: string, n: number) => platformDay(addDays(platformDayStart(day), n));
export const daysBetween = (a: string, b: string) => Math.round((platformDayStart(b).getTime() - platformDayStart(a).getTime()) / 86_400_000);
const lock = (tx: Tx, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`streak:${userId}`}))`);

async function lockedState(tx: Tx, userId: string): Promise<StreakRow> {
  await lock(tx, userId);
  await tx.insert(streakStates).values({ userId }).onConflictDoNothing();
  const [s] = await tx.select().from(streakStates).where(eq(streakStates.userId, userId)).for("update");
  return s;
}

/** The streak as it stands today: a day missed and not protected has already ended it. */
export function streakToday(s: Pick<StreakRow, "current" | "lastDay"> | null | undefined, today = platformDay()): number {
  if (!s?.lastDay) return 0;
  return daysBetween(s.lastDay, today) <= 1 ? s.current : 0;
}

/* ------------------------------------------------------------------ */
/* Counting                                                            */
/* ------------------------------------------------------------------ */

export type DayRow = { day: string; kind: "active" | "protected" };

/** Streak numbers from the covered days alone, so the same history always gives the same answer. */
export function countStreak(days: DayRow[]) {
  let run = 0;
  let longest = 0;
  let total = 0;
  let last: string | null = null;
  for (const d of [...days].sort((x, y) => (x.day < y.day ? -1 : 1))) {
    if (last !== null && daysBetween(last, d.day) > 1) run = 0;
    if (d.kind === "active") {
      run++;
      total++;
    }
    longest = Math.max(longest, run);
    last = d.day;
  }
  return { current: run, longest, totalDays: total, lastDay: last };
}

const daysOf = (exec: Tx | typeof db, userId: string) => exec.select({ day: activityDays.day, kind: activityDays.kind }).from(activityDays).where(eq(activityDays.userId, userId));

async function recount(tx: Tx, userId: string) {
  const c = countStreak(await daysOf(tx, userId));
  await tx.update(streakStates).set({ ...c, updatedAt: new Date() }).where(eq(streakStates.userId, userId));
  return c;
}

/* ------------------------------------------------------------------ */
/* Recording activity                                                  */
/* ------------------------------------------------------------------ */

export type ActivityInput = { userId: string; kind: "challenge" | "game" | "lesson" | "approved"; refId: string; label: string; at?: Date };

/** Record a verified learning activity. Returns whether it opened a new streak day. */
export async function recordActivity(input: ActivityInput, tx?: Tx): Promise<{ newDay: boolean; streak: number }> {
  if (!tx) return db.transaction((t) => recordActivity(input, t));
  const today = platformDay();
  const day = platformDay(input.at ?? new Date());
  const s = await lockedState(tx, input.userId);
  const [event] = await tx
    .insert(activityEvents)
    .values({ userId: input.userId, day, kind: input.kind, refId: input.refId, label: input.label.slice(0, 160) })
    .onConflictDoNothing({ target: [activityEvents.userId, activityEvents.kind, activityEvents.refId] })
    .returning({ id: activityEvents.id });
  if (!event) return { newDay: false, streak: streakToday(s, today) };
  const opened = await tx
    .insert(activityDays)
    .values({ userId: input.userId, day })
    .onConflictDoUpdate({ target: [activityDays.userId, activityDays.day], set: { kind: "active" }, setWhere: eq(activityDays.kind, "protected") })
    .returning();
  if (!opened.length) return { newDay: false, streak: streakToday(s, today) };
  if (s.autoProtect && s.protectionTokens > 0 && day === today) await protectYesterday(tx, s, "used_auto", today);
  const c = await recount(tx, input.userId);
  await awardMilestones(tx, input.userId, c.current);
  return { newDay: true, streak: streakToday(c, today) };
}

/* ------------------------------------------------------------------ */
/* Protection                                                          */
/* ------------------------------------------------------------------ */

async function protectionRules() {
  const s = await getSettings(["engagement.protection_min_streak", "engagement.protection_per_month", "engagement.protection_max_balance"]);
  return { minStreak: s["engagement.protection_min_streak"], perMonth: s["engagement.protection_per_month"], maxBalance: s["engagement.protection_max_balance"] };
}

async function usedThisMonth(tx: Tx | typeof db, userId: string, day: string): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`coalesce(-sum(${streakProtectionEntries.delta}), 0)::int` })
    .from(streakProtectionEntries)
    .where(and(eq(streakProtectionEntries.userId, userId), sql`${streakProtectionEntries.reason} in ('used_auto', 'used_manual')`, sql`date_trunc('month', ${streakProtectionEntries.day}) = date_trunc('month', ${day}::date)`));
  return r?.n ?? 0;
}

/**
 * Can yesterday be covered? Only a single missed day after a streak of the minimum length, and
 * never two protected days in a row: a token bridges a slip, it does not replace learning.
 */
export function repairable(days: DayRow[], minStreak: number, today = platformDay()): { day: string; streak: number } | null {
  const yesterday = shift(today, -1);
  const by = new Map(days.map((d) => [d.day, d.kind]));
  if (by.has(yesterday) || by.get(shift(today, -2)) !== "active") return null;
  const before = countStreak(days.filter((d) => d.day < yesterday)).current;
  return before >= minStreak ? { day: yesterday, streak: before + (by.get(today) === "active" ? 1 : 0) } : null;
}

async function protectYesterday(tx: Tx, s: StreakRow, how: "used_auto" | "used_manual", today = platformDay()): Promise<"ok" | "none" | "limit"> {
  const rules = await protectionRules();
  const fix = s.protectionTokens > 0 ? repairable(await daysOf(tx, s.userId), rules.minStreak, today) : null;
  if (!fix) return "none";
  if ((await usedThisMonth(tx, s.userId, fix.day)) >= rules.perMonth) return "limit";
  const [entry] = await tx
    .insert(streakProtectionEntries)
    .values({ userId: s.userId, delta: -1, reason: how, day: fix.day, idempotencyKey: `protect:${s.userId}:${fix.day}` })
    .onConflictDoNothing({ target: streakProtectionEntries.idempotencyKey })
    .returning();
  if (!entry) return "none";
  await tx.insert(activityDays).values({ userId: s.userId, day: fix.day, kind: "protected" }).onConflictDoNothing();
  await tx.update(streakStates).set({ protectionTokens: s.protectionTokens - 1, updatedAt: new Date() }).where(eq(streakStates.userId, s.userId));
  return "ok";
}

/** The student uses a token for yesterday themselves. */
export async function useProtection(userId: string): Promise<{ streak: number }> {
  return db.transaction(async (tx) => {
    const s = await lockedState(tx, userId);
    if (s.protectionTokens < 1) throw new DomainError("You have no protection tokens.");
    const r = await protectYesterday(tx, s, "used_manual");
    if (r === "none") throw new DomainError("There is no missed day to protect right now.");
    if (r === "limit") throw new DomainError("You have used this month's limit of protection tokens.");
    const c = await recount(tx, userId);
    await awardMilestones(tx, userId, c.current);
    return { streak: streakToday(c) };
  });
}

export async function setAutoProtect(userId: string, on: boolean) {
  await db.insert(streakStates).values({ userId, autoProtect: on }).onConflictDoUpdate({ target: streakStates.userId, set: { autoProtect: on, updatedAt: new Date() } });
}

/** Add tokens (milestone, reward or staff) up to the holding limit, or take some back. Returns the change made. */
export async function addProtection(tx: Tx, input: { userId: string; count: number; reason: "milestone" | "reward" | "admin"; idempotencyKey: string; note?: string | null; createdBy?: string | null }): Promise<number> {
  const s = await lockedState(tx, input.userId);
  const { maxBalance } = await protectionRules();
  const add = input.count < 0 ? Math.max(input.count, -s.protectionTokens) : Math.min(input.count, Math.max(0, maxBalance - s.protectionTokens));
  if (add === 0) return 0;
  const [entry] = await tx
    .insert(streakProtectionEntries)
    .values({ userId: input.userId, delta: add, reason: input.reason, note: input.note ?? null, idempotencyKey: input.idempotencyKey, createdBy: input.createdBy ?? null })
    .onConflictDoNothing({ target: streakProtectionEntries.idempotencyKey })
    .returning();
  if (!entry) return 0;
  await tx.update(streakStates).set({ protectionTokens: s.protectionTokens + add, updatedAt: new Date() }).where(eq(streakStates.userId, input.userId));
  return add;
}

/** Just after midnight in Lagos: use a token for people who missed yesterday and left automatic protection on. */
export async function autoProtectStreaks(now = new Date()): Promise<number> {
  const today = platformDay(now);
  const due = await db
    .select({ userId: streakStates.userId })
    .from(streakStates)
    .where(and(eq(streakStates.autoProtect, true), eq(streakStates.lastDay, shift(today, -2)), sql`${streakStates.protectionTokens} > 0`))
    .limit(5000);
  let n = 0;
  for (const { userId } of due) {
    await db.transaction(async (tx) => {
      const s = await lockedState(tx, userId);
      if ((await protectYesterday(tx, s, "used_auto", today)) !== "ok") return;
      const c = await recount(tx, userId);
      n++;
      await notify({ userId, type: "streak.protected", title: "Your streak was protected", body: `You missed yesterday, so one protection token kept your ${c.current}-day streak alive. Learn something today to carry it on.`, href: "/dashboard/365", dedupeKey: `streak:protected:${userId}:${c.lastDay}` }, tx);
    });
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* Milestones                                                          */
/* ------------------------------------------------------------------ */

async function awardMilestones(tx: Tx, userId: string, streak: number) {
  const due = await tx
    .select()
    .from(engagementMilestones)
    .where(and(eq(engagementMilestones.active, true), lte(engagementMilestones.days, streak), sql`not exists (select 1 from user_achievements a where a.user_id = ${userId} and a.milestone_days = ${engagementMilestones.days})`))
    .orderBy(asc(engagementMilestones.days));
  for (const m of due) {
    const badge = m.badgeKey ? await tx.query.achievementBadges.findFirst({ where: and(eq(achievementBadges.key, m.badgeKey), eq(achievementBadges.active, true)) }) : null;
    const [won] = await tx
      .insert(userAchievements)
      .values({ userId, milestoneDays: m.days, badgeKey: badge?.key ?? null, title: badge?.name ?? m.title, rewardNgn: m.rewardNgn, tokens: m.protectionTokens })
      .onConflictDoNothing()
      .returning();
    if (!won) continue;
    if (compareNgn(m.rewardNgn, "0") > 0) {
      await issueCredit({ userId, amountNgn: m.rewardNgn, type: "streak_reward", source: "tutorlink_365", reason: `${m.days}-day streak: ${m.title}`, referenceType: "achievement", referenceId: won.id, idempotencyKey: `streak:${userId}:${m.days}` }, tx);
    }
    const tokens = m.protectionTokens ? await addProtection(tx, { userId, count: m.protectionTokens, reason: "milestone", idempotencyKey: `streak-token:${userId}:${m.days}`, note: `${m.days}-day milestone` }) : 0;
    const extras = [Number(m.rewardNgn) > 0 ? `${Number(m.rewardNgn).toLocaleString("en-NG")} credits` : null, tokens ? `${tokens} streak protection token${tokens > 1 ? "s" : ""}` : null].filter(Boolean).join(" and ");
    await notify({ userId, type: "achievement.milestone", title: `${m.days} days: ${won.title}`, body: `Congratulations! You have learned for ${m.days} days in a row${extras ? ` and earned ${extras}` : ""}.`, href: "/dashboard/365", dedupeKey: `achievement:${userId}:${m.days}` }, tx);
  }
}

export async function pendingCelebration(userId: string) {
  const [a] = await db
    .select({ id: userAchievements.id, title: userAchievements.title, days: userAchievements.milestoneDays, rewardNgn: userAchievements.rewardNgn, tokens: userAchievements.tokens, icon: achievementBadges.icon, tone: achievementBadges.tone })
    .from(userAchievements)
    .leftJoin(achievementBadges, eq(achievementBadges.key, userAchievements.badgeKey))
    .where(and(eq(userAchievements.userId, userId), isNull(userAchievements.celebratedAt)))
    .orderBy(desc(userAchievements.achievedAt))
    .limit(1);
  return a ?? null;
}

export async function markCelebrated(userId: string) {
  await db.update(userAchievements).set({ celebratedAt: new Date() }).where(and(eq(userAchievements.userId, userId), isNull(userAchievements.celebratedAt)));
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function listMilestones() {
  return db
    .select({ days: engagementMilestones.days, title: engagementMilestones.title, rewardNgn: engagementMilestones.rewardNgn, protectionTokens: engagementMilestones.protectionTokens, active: engagementMilestones.active, badgeKey: engagementMilestones.badgeKey, badgeName: achievementBadges.name, icon: achievementBadges.icon, tone: achievementBadges.tone, description: achievementBadges.description })
    .from(engagementMilestones)
    .leftJoin(achievementBadges, eq(achievementBadges.key, engagementMilestones.badgeKey))
    .orderBy(asc(engagementMilestones.days));
}

export async function achievementsOf(userId: string) {
  return db
    .select({ id: userAchievements.id, title: userAchievements.title, days: userAchievements.milestoneDays, badgeKey: userAchievements.badgeKey, achievedAt: userAchievements.achievedAt, icon: achievementBadges.icon, tone: achievementBadges.tone, description: achievementBadges.description })
    .from(userAchievements)
    .leftJoin(achievementBadges, eq(achievementBadges.key, userAchievements.badgeKey))
    .where(eq(userAchievements.userId, userId))
    .orderBy(asc(userAchievements.achievedAt));
}

export type EngagementSummary = {
  streak: number;
  longest: number;
  totalDays: number;
  tokens: number;
  autoProtect: boolean;
  doneToday: boolean;
  atRisk: boolean;
  repair: { day: string; streak: number } | null;
  next: { days: number; title: string; rewardNgn: string; tokens: number; remaining: number } | null;
};

export async function engagementSummary(userId: string): Promise<EngagementSummary> {
  const today = platformDay();
  const [state, milestones, rules, mine, recent] = await Promise.all([db.query.streakStates.findFirst({ where: eq(streakStates.userId, userId) }), listMilestones(), protectionRules(), db.select({ d: userAchievements.milestoneDays }).from(userAchievements).where(eq(userAchievements.userId, userId)), daysOf(db, userId)]);
  const streak = streakToday(state, today);
  const doneToday = state?.lastDay === today;
  const got = new Set(mine.map((m) => m.d));
  const next = milestones.find((m) => m.active && m.days > streak && !got.has(m.days)) ?? milestones.find((m) => m.active && m.days > streak);
  return {
    streak,
    longest: state?.longest ?? 0,
    totalDays: state?.totalDays ?? 0,
    tokens: state?.protectionTokens ?? 0,
    autoProtect: state?.autoProtect ?? true,
    doneToday,
    atRisk: streak > 0 && !doneToday,
    repair: state && state.protectionTokens > 0 ? repairable(recent, rules.minStreak, today) : null,
    next: next ? { days: next.days, title: next.badgeName ?? next.title, rewardNgn: got.has(next.days) ? "0" : next.rewardNgn, tokens: got.has(next.days) ? 0 : next.protectionTokens, remaining: next.days - streak } : null,
  };
}

/** The last `n` platform days, oldest first, for the activity strip. */
export async function activityStrip(userId: string, n = 35) {
  const today = platformDay();
  const from = shift(today, -(n - 1));
  const rows = await asMember(userId, (tx) => tx.select({ day: activityDays.day, kind: activityDays.kind }).from(activityDays).where(and(eq(activityDays.userId, userId), gte(activityDays.day, from))));
  const by = new Map(rows.map((r) => [r.day, r.kind]));
  return Array.from({ length: n }, (_, i) => {
    const day = shift(from, i);
    return { day, kind: by.get(day) ?? null };
  });
}

export async function recentActivity(userId: string, limit = 20) {
  return asMember(userId, (tx) => tx.select().from(activityEvents).where(eq(activityEvents.userId, userId)).orderBy(desc(activityEvents.createdAt)).limit(limit));
}

export async function protectionHistory(userId: string, limit = 20) {
  return asMember(userId, (tx) => tx.select().from(streakProtectionEntries).where(eq(streakProtectionEntries.userId, userId)).orderBy(desc(streakProtectionEntries.createdAt)).limit(limit));
}

/* ------------------------------------------------------------------ */
/* Learning profile: level, interests, privacy, reminders               */
/* ------------------------------------------------------------------ */

const ALIAS_A = ["Bright", "Swift", "Calm", "Bold", "Keen", "Sunny", "Clever", "Steady", "Lively", "Noble"];
const ALIAS_B = ["Falcon", "Baobab", "River", "Drum", "Lantern", "Savannah", "Eagle", "Palm", "Comet", "Antelope"];

export async function learningProfile(userId: string) {
  const found = await db.query.learningProfiles.findFirst({ where: eq(learningProfiles.userId, userId) });
  if (found) return found;
  const r = randomBytes(9);
  const alias = `${ALIAS_A[r[0] % 10]} ${ALIAS_B[r[1] % 10]} ${(r[2] % 90) + 10}`;
  await db.insert(learningProfiles).values({ userId, alias, handle: r.toString("hex").slice(0, 14) }).onConflictDoNothing();
  return (await db.query.learningProfiles.findFirst({ where: eq(learningProfiles.userId, userId) }))!;
}

/** Under 18 by the date of birth on their own learner record. Such accounts are never shown by name. */
export async function isMinor(userId: string): Promise<boolean> {
  const r = await db.execute<{ m: boolean }>(sql`select exists (select 1 from learners where user_id = ${userId} and date_of_birth > (now() - interval '18 years')::date) as m`);
  return !!r.rows[0]?.m;
}

export async function saveLearningProfile(userId: string, input: { level: Level; interests: string[]; visibility: "name" | "alias" | "hidden"; alias: string; showAchievements: boolean }) {
  await learningProfile(userId);
  const alias = input.alias.trim().replace(/\s+/g, " ");
  if (!/^[\p{L}\p{N} _.-]{3,24}$/u.test(alias) || /@|\d{6,}|www\.|\.com/i.test(alias)) throw new DomainError("Choose a nickname of 3 to 24 letters or numbers, with no contact details.");
  if (input.visibility === "name" && (await isMinor(userId))) throw new DomainError("Learners under 18 appear under a nickname, to protect their privacy.");
  const interests = input.interests.filter((i) => (INTERESTS as readonly string[]).includes(i));
  await db.update(learningProfiles).set({ level: input.level, interests, visibility: input.visibility, alias, showAchievements: input.showAchievements, updatedAt: new Date() }).where(eq(learningProfiles.userId, userId));
}

export async function saveReminders(userId: string, input: { morning: boolean; evening: boolean; morningHour: number; eveningHour: number }) {
  await learningProfile(userId);
  if (input.morningHour < 4 || input.morningHour > 12 || input.eveningHour < 13 || input.eveningHour > 23) throw new DomainError("Pick a morning time up to noon and an evening time after noon.");
  await db.update(learningProfiles).set({ morningReminder: input.morning, eveningReminder: input.evening, morningHour: input.morningHour, eveningHour: input.eveningHour, updatedAt: new Date() }).where(eq(learningProfiles.userId, userId));
}

/** What a public achievement page may show. Null when hidden, closed or unknown. */
export async function publicAchievements(handle: string) {
  if (!/^[0-9a-f]{14}$/.test(handle)) return null;
  const r = await db.execute<{ user_id: string; name: string; longest: number; total: number; current: number; last_day: string | null }>(sql`
    select p.user_id, tl_public_name(p.user_id) as name, coalesce(s.longest, 0) as longest, coalesce(s.total_days, 0) as total, coalesce(s.current, 0) as current, to_char(s.last_day, 'YYYY-MM-DD') as last_day
    from learning_profiles p join users u on u.id = p.user_id left join streak_states s on s.user_id = p.user_id
    where p.handle = ${handle} and p.show_achievements and p.visibility <> 'hidden' and u.deleted_at is null and u.deactivated_at is null and u.status = 'active'`);
  const row = r.rows[0];
  if (!row) return null;
  return { name: row.name, longest: Number(row.longest), totalDays: Number(row.total), streak: streakToday({ current: Number(row.current), lastDay: row.last_day }), badges: await achievementsOf(row.user_id) };
}

/* ------------------------------------------------------------------ */
/* Lessons and staff-approved activities                               */
/* ------------------------------------------------------------------ */

/** A completed session is a learning day for the person who booked it for themselves. */
export async function recordLesson(tx: Tx, bookingId: string) {
  const b = await tx.query.bookings.findFirst({ where: eq(bookings.id, bookingId), columns: { id: true, studentId: true, learnerId: true, endsAt: true, status: true } });
  if (!b || b.status !== "completed") return;
  if (b.learnerId) {
    const l = await tx.query.learners.findFirst({ where: eq(learners.id, b.learnerId), columns: { userId: true } });
    if (l?.userId !== b.studentId) return; // a child's lesson is not the parent's streak
  }
  // It counts for the day it was held, when it is confirmed within a few days.
  if (Date.now() - b.endsAt.getTime() > 4 * 86_400_000 || b.endsAt.getTime() > Date.now()) return;
  await recordActivity({ userId: b.studentId, kind: "lesson", refId: b.id, label: "Completed a tutoring session", at: b.endsAt }, tx);
}

export const activityCodeHash = (code: string) => keyedHash("activity-code", code.trim().toUpperCase().replace(/[\s-]/g, ""));

export async function confirmApprovedActivity(userId: string, code: string): Promise<{ title: string; streak: number }> {
  if (!(await rateLimit(`activity-code:${userId}`, 8, 3600))) throw new DomainError("Too many tries. Please wait an hour.");
  const today = platformDay();
  const a = await db.query.approvedActivities.findFirst({ where: eq(approvedActivities.codeHash, activityCodeHash(code)) });
  if (!a || !a.active || a.opensOn > today || a.closesOn < today) throw new DomainError("That code is not valid today. Check it with the organiser.");
  const before = await db.query.activityEvents.findFirst({ where: and(eq(activityEvents.userId, userId), eq(activityEvents.kind, "approved"), eq(activityEvents.refId, a.id)) });
  if (before) throw new DomainError("You have already used this code.");
  const r = await recordActivity({ userId, kind: "approved", refId: a.id, label: a.title });
  return { title: a.title, streak: r.streak };
}
