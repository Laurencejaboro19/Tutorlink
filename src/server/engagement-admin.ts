import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { achievementBadges, activityDays, activityEvents, approvedActivities, creditEntries, engagementMilestones, planEntitlements, questionBank, streakProtectionEntries, streakStates, userAchievements, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { ngn, toKobo } from "@/lib/money";
import { notify } from "@/lib/notify";
import { DomainError } from "@/lib/result";
import { settingDefaults, type SettingKey } from "@/lib/settings";
import { platformDay } from "@/lib/time";
import { requirePermission, updateSetting, type AdminActor } from "./admin";
import { OPTION_KEYS, validateQuestions, type QuestionInput } from "./challenges";
import { activityCodeHash, addProtection, countStreak, LEVEL_GROUPS, listMilestones, streakToday, type LevelGroup } from "./engagement";
import type { EntitlementKey, PlanCode } from "./plans";

/** Everything the Super Admin controls in TutorLink 365. Other admins need `engagement.manage` granted to them by name. */

/* ---------------- numbers ---------------- */

export async function engagementAnalytics() {
  const today = platformDay();
  const { rows } = await db.execute<Record<string, string | null>>(sql`
    select
      (select count(distinct user_id) from activity_days where kind = 'active' and day = ${today}) as dau,
      (select count(distinct user_id) from activity_days where kind = 'active' and day > ${today}::date - 7) as wau,
      (select count(distinct user_id) from activity_days where kind = 'active' and day > ${today}::date - 30) as mau,
      (select count(*) from users where is_student and status = 'active' and deleted_at is null) as students,
      (select count(distinct a.user_id) from attempts a join challenges c on c.id = a.challenge_id where c.scheduled_for = ${today} and a.status = 'submitted') as played_today,
      (select count(*) from attempts a join challenges c on c.id = a.challenge_id where c.scheduled_for > ${today}::date - 30 and a.status = 'submitted') as attempts_30,
      (select count(distinct a.user_id) from attempts a join challenges c on c.id = a.challenge_id where c.scheduled_for > ${today}::date - 30 and a.status = 'submitted') as players_30,
      (select round(avg(current), 1) from streak_states where current > 0 and last_day >= ${today}::date - 1) as avg_streak,
      (select count(*) from streak_states where current > 0 and last_day >= ${today}::date - 1) as running,
      (select count(*) from user_achievements where milestone_days = 365) as legends,
      (select coalesce(sum(amount_ngn), 0) from credit_entries where amount_ngn > 0 and type <> 'reversal' and status = 'available') as issued,
      (select coalesce(-sum(amount_ngn), 0) from credit_entries where status = 'available' and (type in ('redemption', 'reward_redemption') or (type = 'reversal' and source in ('booking', 'reward', 'product')))) as redeemed,
      (select coalesce(sum(amount_ngn), 0) from credit_entries where type = 'streak_reward' and status = 'available') as streak_issued,
      (select coalesce(sum(amount_ngn), 0) from credit_entries where status = 'available') as outstanding`);
  const r = rows[0];
  const n = (k: string) => Number(r[k] ?? 0);
  const byDay = await db.execute<{ day: string; n: number }>(sql`select to_char(d, 'YYYY-MM-DD') as day, (select count(distinct user_id)::int from activity_days a where a.kind = 'active' and a.day = d::date) as n from generate_series(${today}::date - 29, ${today}::date, interval '1 day') d order by d`);
  return { dau: n("dau"), wau: n("wau"), mau: n("mau"), students: n("students"), playedToday: n("played_today"), attempts30: n("attempts_30"), players30: n("players_30"), avgStreak: n("avg_streak"), running: n("running"), legends: n("legends"), issued: n("issued"), redeemed: n("redeemed"), streakIssued: n("streak_issued"), outstanding: n("outstanding"), byDay: byDay.rows.map((d) => ({ day: d.day, n: Number(d.n) })) };
}

/* ---------------- milestones and badges ---------------- */

export const BADGE_ICONS = ["spark", "book", "trophy", "compass", "medal", "rocket", "mountain", "crown", "star", "flask", "leaf", "heart"] as const;
export const BADGE_TONES = ["brand", "teal", "gold", "rose"] as const;

export async function saveMilestone(actor: AdminActor, d: { days: number; title: string; rewardNgn: string; protectionTokens: number; badgeKey: string | null; active: boolean; isNew: boolean }) {
  const role = requirePermission(actor, "engagement.manage");
  if (!Number.isInteger(d.days) || d.days < 1 || d.days > 3650) throw new DomainError("Days must be between 1 and 3,650.");
  if (toKobo(d.rewardNgn) > 10_000_000n) throw new DomainError("A milestone can give at most 100,000 credits.");
  await db.transaction(async (tx) => {
    const before = await tx.query.engagementMilestones.findFirst({ where: eq(engagementMilestones.days, d.days) });
    if (d.isNew && before) throw new DomainError(`There is already a ${d.days}-day milestone.`);
    const values = { title: d.title.trim(), rewardNgn: ngn(d.rewardNgn), protectionTokens: d.protectionTokens, badgeKey: d.badgeKey || null, active: d.active, updatedBy: actor.id, updatedAt: new Date() };
    await tx.insert(engagementMilestones).values({ days: d.days, ...values }).onConflictDoUpdate({ target: engagementMilestones.days, set: values });
    await audit({ actorId: actor.id, actorRole: role, action: "engagement.milestone", targetType: "milestone", targetId: String(d.days), before: before ?? undefined, after: values }, tx);
  });
}

export async function listBadges() {
  return db.select({ b: achievementBadges, holders: sql<number>`(select count(*)::int from user_achievements a where a.badge_key = "achievement_badges"."key")` }).from(achievementBadges).orderBy(desc(achievementBadges.active), asc(achievementBadges.name));
}

export async function saveBadge(actor: AdminActor, d: { key: string | null; name: string; description: string; icon: string; tone: string; active: boolean }) {
  const role = requirePermission(actor, "engagement.manage");
  if (!(BADGE_ICONS as readonly string[]).includes(d.icon) || !(BADGE_TONES as readonly string[]).includes(d.tone)) throw new DomainError("Choose an icon and colour from the list.");
  const key = d.key || d.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
  if (!key) throw new DomainError("Enter a badge name.");
  await db.transaction(async (tx) => {
    const before = await tx.query.achievementBadges.findFirst({ where: eq(achievementBadges.key, key) });
    if (!d.key && before) throw new DomainError("A badge with that name already exists.");
    const values = { name: d.name.trim(), description: d.description.trim(), icon: d.icon, tone: d.tone, active: d.active, updatedBy: actor.id, updatedAt: new Date() };
    await tx.insert(achievementBadges).values({ key, ...values }).onConflictDoUpdate({ target: achievementBadges.key, set: values });
    await audit({ actorId: actor.id, actorRole: role, action: "engagement.badge", targetType: "badge", targetId: key, before: before ?? undefined, after: values }, tx);
  });
}

/* ---------------- people ---------------- */

export async function findStudents(q: string) {
  const term = q.trim();
  return db
    .select({ id: users.id, name: users.fullName, email: users.email, current: streakStates.current, longest: streakStates.longest, totalDays: streakStates.totalDays, lastDay: streakStates.lastDay, tokens: streakStates.protectionTokens })
    .from(users)
    .leftJoin(streakStates, eq(streakStates.userId, users.id))
    .where(and(eq(users.isStudent, true), sql`${users.deletedAt} is null`, term ? or(ilike(users.fullName, `%${term}%`), ilike(users.email, `%${term}%`)) : undefined))
    .orderBy(desc(sql`coalesce(${streakStates.current}, 0)`), asc(users.fullName))
    .limit(50)
    .then((rows) => rows.map((r) => ({ ...r, streak: streakToday({ current: r.current ?? 0, lastDay: r.lastDay }) })));
}

export async function studentEngagement(userId: string) {
  const [u, state, events, tokens, badges, credits] = await Promise.all([
    db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, fullName: true, email: true } }),
    db.query.streakStates.findFirst({ where: eq(streakStates.userId, userId) }),
    db.select().from(activityEvents).where(eq(activityEvents.userId, userId)).orderBy(desc(activityEvents.createdAt)).limit(40),
    db.select().from(streakProtectionEntries).where(eq(streakProtectionEntries.userId, userId)).orderBy(desc(streakProtectionEntries.createdAt)).limit(30),
    db.select().from(userAchievements).where(eq(userAchievements.userId, userId)).orderBy(desc(userAchievements.achievedAt)),
    db.select().from(creditEntries).where(eq(creditEntries.userId, userId)).orderBy(desc(creditEntries.createdAt)).limit(40),
  ]);
  return u ? { user: u, state: state ?? null, streak: streakToday(state), events, tokens, badges, credits } : null;
}

export async function adjustTokens(actor: AdminActor, userId: string, change: number, note: string) {
  const role = requirePermission(actor, "engagement.manage");
  if (actor.id === userId) throw new DomainError("Someone else has to change your own balance.");
  if (!Number.isInteger(change) || change === 0 || Math.abs(change) > 10) throw new DomainError("Enter a change between -10 and 10.");
  if (note.trim().length < 5) throw new DomainError("Say why, for the record.");
  return db.transaction(async (tx) => {
    const done = await addProtection(tx, { userId, count: change, reason: "admin", note: note.trim().slice(0, 200), createdBy: actor.id, idempotencyKey: `admin-token:${crypto.randomUUID()}` });
    if (!done) throw new DomainError(change > 0 ? "This student already holds the most tokens allowed." : "There are no tokens to remove.");
    await audit({ actorId: actor.id, actorRole: role, action: "engagement.tokens", targetType: "user", targetId: userId, after: { change: done, note: note.trim() } }, tx);
    if (done > 0) await notify({ userId, type: "streak.protected", title: `You received ${done} streak protection token${done > 1 ? "s" : ""}`, body: note.trim(), href: "/dashboard/365", dedupeKey: `token-gift:${userId}:${Date.now()}` }, tx);
    return done;
  });
}

/** Remove a learning day found to be fraudulent. The streak is recounted; credits already given are reversed separately. */
export async function removeActivityDay(actor: AdminActor, userId: string, day: string, reason: string) {
  const role = requirePermission(actor, "engagement.manage");
  if (actor.id === userId) throw new DomainError("Someone else has to change your own history.");
  if (reason.trim().length < 5) throw new DomainError("Say why, for the record.");
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`streak:${userId}`}))`);
    const gone = await tx.delete(activityDays).where(and(eq(activityDays.userId, userId), eq(activityDays.day, day))).returning();
    if (!gone.length) throw new DomainError("No learning day found on that date.");
    const c = countStreak(await tx.select({ day: activityDays.day, kind: activityDays.kind }).from(activityDays).where(eq(activityDays.userId, userId)));
    await tx.update(streakStates).set({ ...c, updatedAt: new Date() }).where(eq(streakStates.userId, userId));
    await audit({ actorId: actor.id, actorRole: role, action: "engagement.day_removed", targetType: "user", targetId: userId, before: { day }, after: { ...c, reason: reason.trim() } }, tx);
  });
}

export async function giveBadge(actor: AdminActor, userId: string, badgeKey: string) {
  const role = requirePermission(actor, "engagement.manage");
  if (actor.id === userId) throw new DomainError("Someone else has to give you a badge.");
  await db.transaction(async (tx) => {
    const b = await tx.query.achievementBadges.findFirst({ where: and(eq(achievementBadges.key, badgeKey), eq(achievementBadges.active, true)) });
    if (!b) throw new DomainError("Badge not found.");
    const [row] = await tx.insert(userAchievements).values({ userId, badgeKey, title: b.name, awardedBy: actor.id }).onConflictDoNothing().returning();
    if (!row) throw new DomainError("This student already has that badge.");
    await notify({ userId, type: "achievement.badge", title: `New badge: ${b.name}`, body: b.description, href: "/dashboard/365", dedupeKey: `badge:${userId}:${badgeKey}` }, tx);
    await audit({ actorId: actor.id, actorRole: role, action: "engagement.badge_given", targetType: "user", targetId: userId, after: { badgeKey } }, tx);
  });
}

/* ---------------- settings, plans, codes, question bank ---------------- */

export const ENGAGEMENT_SETTINGS = (Object.keys(settingDefaults) as SettingKey[]).filter((k) => k.startsWith("engagement."));

export async function saveEngagementSetting(actor: AdminActor, key: string, value: string) {
  requirePermission(actor, "engagement.manage");
  if (!(ENGAGEMENT_SETTINGS as string[]).includes(key)) throw new DomainError("Unknown setting.");
  if (key === "engagement.morning_hour" && !(Number(value) >= 4 && Number(value) <= 12)) throw new DomainError("Choose an hour from 4 to 12.");
  if (key === "engagement.evening_hour" && !(Number(value) >= 13 && Number(value) <= 23)) throw new DomainError("Choose an hour from 13 to 23.");
  await updateSetting(actor, key, value, "engagement.manage");
}

export async function listEntitlements() {
  return db.select().from(planEntitlements).orderBy(asc(planEntitlements.feature), asc(planEntitlements.planCode));
}

export async function saveEntitlement(actor: AdminActor, d: { planCode: PlanCode; feature: EntitlementKey; allowed: boolean; monthlyLimit: number | null }) {
  const role = requirePermission(actor, "plans.configure");
  // Fixed by policy, not a preference: free tutors never author challenges, and selling needs Premium+.
  if (d.allowed && d.feature === "challenge.create" && d.planCode === "free") throw new DomainError("Free tutors cannot create challenges. That rule is fixed.");
  if (d.allowed && d.feature === "marketplace.sell" && d.planCode !== "premium_plus") throw new DomainError("Selling on the marketplace is for Premium+ tutors only. That rule is fixed.");
  const before = await db.query.planEntitlements.findFirst({ where: and(eq(planEntitlements.planCode, d.planCode), eq(planEntitlements.feature, d.feature)) });
  await db.insert(planEntitlements).values({ ...d, updatedBy: actor.id }).onConflictDoUpdate({ target: [planEntitlements.planCode, planEntitlements.feature], set: { allowed: d.allowed, monthlyLimit: d.monthlyLimit, updatedBy: actor.id, updatedAt: new Date() } });
  await audit({ actorId: actor.id, actorRole: role, action: "plans.entitlement", targetType: "plan", targetId: `${d.planCode}:${d.feature}`, before: before ?? undefined, after: d });
}

export async function listApprovedActivities() {
  return db.select({ a: approvedActivities, used: sql<number>`(select count(*)::int from activity_events e where e.kind = 'approved' and e.ref_id = "approved_activities"."id")` }).from(approvedActivities).orderBy(desc(approvedActivities.closesOn)).limit(100);
}

export async function createApprovedActivity(actor: AdminActor, d: { title: string; code: string; opensOn: string; closesOn: string }) {
  const role = requirePermission(actor, "engagement.manage");
  const code = d.code.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!/^[A-Z0-9]{6,20}$/.test(code)) throw new DomainError("Use a code of 6 to 20 letters and numbers.");
  if (d.closesOn < d.opensOn) throw new DomainError("The last day must be on or after the first day.");
  const [row] = await db.insert(approvedActivities).values({ title: d.title.trim(), codeHash: activityCodeHash(code), opensOn: d.opensOn, closesOn: d.closesOn, createdBy: actor.id }).onConflictDoNothing().returning();
  if (!row) throw new DomainError("That code has been used before. Choose another.");
  await audit({ actorId: actor.id, actorRole: role, action: "engagement.activity_created", targetType: "approved_activity", targetId: row.id, after: { title: row.title, opensOn: row.opensOn, closesOn: row.closesOn } });
}

export async function setApprovedActivity(actor: AdminActor, id: string, active: boolean) {
  const role = requirePermission(actor, "engagement.manage");
  await db.update(approvedActivities).set({ active }).where(eq(approvedActivities.id, id));
  await audit({ actorId: actor.id, actorRole: role, action: active ? "engagement.activity_on" : "engagement.activity_off", targetType: "approved_activity", targetId: id });
}

export async function addBankQuestion(actor: AdminActor, d: { level: LevelGroup; topic: string; difficulty: "easy" | "medium" | "hard"; question: QuestionInput }) {
  const role = requirePermission(actor, "engagement.manage");
  if (!LEVEL_GROUPS.includes(d.level)) throw new DomainError("Choose a level.");
  validateQuestions([d.question]);
  if (d.question.options.length !== 4) throw new DomainError("Daily questions use exactly four options.");
  const [row] = await db
    .insert(questionBank)
    .values({ key: `staff-${crypto.randomUUID().slice(0, 12)}`, level: d.level, topic: d.topic.trim(), difficulty: d.difficulty, prompt: d.question.prompt.trim(), options: d.question.options.map((o, i) => ({ key: OPTION_KEYS[i], text: o.text.trim() })), correctKey: d.question.correctKey, explanation: d.question.explanation?.trim() || null, createdBy: actor.id })
    .returning({ id: questionBank.id });
  await audit({ actorId: actor.id, actorRole: role, action: "engagement.bank_added", targetType: "question", targetId: row.id, after: { level: d.level, topic: d.topic } });
}

export async function setBankQuestion(actor: AdminActor, id: string, active: boolean) {
  const role = requirePermission(actor, "engagement.manage");
  await db.update(questionBank).set({ active }).where(eq(questionBank.id, id));
  await audit({ actorId: actor.id, actorRole: role, action: active ? "engagement.bank_on" : "engagement.bank_off", targetType: "question", targetId: id });
}

export async function creditLedger(f: { type?: string; page?: number }) {
  const size = 50;
  const page = Math.max(1, f.page ?? 1);
  const where = f.type && (creditEntries.type.enumValues as readonly string[]).includes(f.type) ? eq(creditEntries.type, f.type as (typeof creditEntries.type.enumValues)[number]) : inArray(creditEntries.status, [...creditEntries.status.enumValues]);
  const [rows, [{ n }]] = await Promise.all([
    db.select({ e: creditEntries, name: users.fullName, email: users.email }).from(creditEntries).innerJoin(users, eq(users.id, creditEntries.userId)).where(where).orderBy(desc(creditEntries.createdAt)).limit(size).offset((page - 1) * size),
    db.select({ n: count() }).from(creditEntries).where(where),
  ]);
  return { rows, total: n, page, pageCount: Math.max(1, Math.ceil(n / size)) };
}

export { listMilestones };
