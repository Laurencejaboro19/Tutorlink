import { and, count, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { asMember } from "@/db/member";
import { activityDays, activityEvents, attempts, challenges, creditEntries, gameSessions, learners, learningProfiles, notifications, pushSubscriptions, questions, rewardItems, streakProtectionEntries, streakStates, userAchievements, users } from "@/db/schema";
import { addDays, platformDay, platformDayStart } from "@/lib/time";
import { board } from "@/server/boards";
import { archiveChallenge, createChallenge, reviewChallenge, staffPublish, staffSaveChallenge, startAttempt, submitAttempt, submitForReview, updateChallenge, type ChallengeInput } from "@/server/challenges";
import { creditBalance, creditSummary, expireCredits, issueCredit, spendCredit } from "@/server/credits";
import { ensureDailyChallenge, todaysChallenge } from "@/server/daily-challenge";
import { activityCodeHash, addProtection, autoProtectStreaks, confirmApprovedActivity, countStreak, engagementSummary, learningProfile, publicAchievements, recordActivity, repairable, saveLearningProfile, useProtection as protectNow, type DayRow } from "@/server/engagement";
import { adjustTokens, createApprovedActivity, removeActivityDay, saveEntitlement, saveMilestone } from "@/server/engagement-admin";
import { finishGame, gameLocks, mathsItem, startGame } from "@/server/games";
import { flushPushQueue, isPushEndpoint, subscribePush, vapidKeys } from "@/server/push";
import { EVENING, MORNING, sendStreakReminders } from "@/server/reminders";
import { redeemReward, rewardShelf, saveRewardItem, settleRedemption } from "@/server/rewards";
import { createUser, givePlan, truncateAll } from "./setup";

const today = platformDay();
const back = (n: number) => platformDay(addDays(platformDayStart(today), -n));
const active = (...ns: number[]): DayRow[] => ns.map((n) => ({ day: back(n), kind: "active" as const }));
const boss = (id: string) => ({ id, adminRole: "super" as const, stepUpAt: new Date() });

/** Learning days from `from` days ago to `to` days ago, through the real service. */
async function learn(userId: string, from: number, to: number) {
  for (let n = from; n >= to; n--) await recordActivity({ userId, kind: "challenge", refId: crypto.randomUUID(), label: "Quiz", at: new Date(platformDayStart(back(n)).getTime() + 10 * 3_600_000) });
}

const quiz = (over: Partial<ChallengeInput> = {}): ChallengeInput => ({
  title: "Quick quiz",
  category: "Mathematics",
  level: "senior_secondary",
  scheduledFor: today,
  timeLimitSeconds: 300,
  maxAttempts: 2,
  questions: [1, 2].map((n) => ({ prompt: `What is ${n} + ${n}?`, options: [{ key: "A", text: String(n * 2) }, { key: "B", text: "0" }], correctKey: "A", explanation: "", points: 5 })),
  ...over,
});

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`delete from platform_settings where key like 'engagement.%'`);
});

describe("counting a streak", () => {
  it("counts consecutive days, ends after a gap, and lets a protected day bridge without adding to it", () => {
    expect(countStreak(active(3, 2, 1, 0))).toMatchObject({ current: 4, longest: 4, totalDays: 4, lastDay: today });
    expect(countStreak(active(9, 8, 7, 6, 1, 0))).toMatchObject({ current: 2, longest: 4, totalDays: 6 });
    expect(countStreak([...active(4, 3, 2, 0), { day: back(1), kind: "protected" }])).toMatchObject({ current: 4, longest: 4, totalDays: 4 });
    expect(countStreak([])).toMatchObject({ current: 0, longest: 0, lastDay: null });
  });

  it("only offers protection for one missed day after a real streak, never two in a row", () => {
    expect(repairable(active(4, 3, 2), 3, today)).toMatchObject({ day: back(1), streak: 3 });
    expect(repairable(active(3, 2), 3, today)).toBeNull();
    expect(repairable(active(5, 4, 3), 3, today)).toBeNull();
    expect(repairable([...active(6, 5, 4, 3), { day: back(2), kind: "protected" }], 3, today)).toBeNull();
    expect(repairable(active(4, 3, 2, 1), 3, today)).toBeNull();
  });
});

describe("recording activity", () => {
  it("counts a day once however many activities or replays arrive, even at the same moment", async () => {
    const u = await createUser({ isStudent: true });
    const ref = crypto.randomUUID();
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => recordActivity({ userId: u.id, kind: "game", refId: ref, label: "Round" })));
    expect(all.filter((r) => r.newDay)).toHaveLength(1);
    await recordActivity({ userId: u.id, kind: "game", refId: crypto.randomUUID(), label: "Another" });
    expect(await db.$count(activityEvents)).toBe(2);
    expect(await engagementSummary(u.id)).toMatchObject({ streak: 1, totalDays: 1, doneToday: true, atRisk: false });
  });

  it("does not count opening the dashboard", async () => {
    const u = await createUser({ isStudent: true });
    await engagementSummary(u.id);
    await learningProfile(u.id);
    expect(await db.$count(activityDays)).toBe(0);
  });

  it("a challenge counts only when it is really attempted", async () => {
    const admin = await createUser({ adminRole: "super" });
    const u = await createUser({ isStudent: true });
    const c = await staffSaveChallenge(boss(admin.id), null, quiz());
    await staffPublish(boss(admin.id), c.id);
    const fast = await startAttempt(u.id, c.id);
    await submitAttempt(u.id, fast.attempt.id, Object.fromEntries(fast.questions.map((x) => [x.id, "A"])));
    expect(await db.$count(activityDays)).toBe(0); // answered in under five seconds
    const real = await startAttempt(u.id, c.id);
    await db.update(attempts).set({ startedAt: new Date(Date.now() - 40_000) }).where(eq(attempts.id, real.attempt.id));
    await submitAttempt(u.id, real.attempt.id, Object.fromEntries(real.questions.map((x) => [x.id, "B"])));
    expect((await engagementSummary(u.id)).streak).toBe(1);
  });

  it("an approved activity needs its code, inside its dates, once per person", async () => {
    const admin = await createUser({ adminRole: "super" });
    const u = await createUser({ isStudent: true });
    await createApprovedActivity(boss(admin.id), { title: "Science webinar", code: "ATOMS2026", opensOn: today, closesOn: today });
    await expect(confirmApprovedActivity(u.id, "WRONG1")).rejects.toThrow(/not valid/);
    expect(await confirmApprovedActivity(u.id, "atoms-2026")).toMatchObject({ title: "Science webinar", streak: 1 });
    await expect(confirmApprovedActivity(u.id, "ATOMS2026")).rejects.toThrow(/already used/);
    expect(activityCodeHash("a b-c")).toBe(activityCodeHash("ABC"));
    await expect(createApprovedActivity({ id: u.id, adminRole: null }, { title: "Mine", code: "CHEAT123", opensOn: today, closesOn: today })).rejects.toThrow();
  });
});

describe("milestones and credits", () => {
  it("pays day 7 once: credits, token, badge and notification", async () => {
    const u = await createUser({ isStudent: true });
    await learn(u.id, 6, 0);
    expect(await creditBalance(u.id)).toBe("10.00");
    const s = await engagementSummary(u.id);
    expect(s).toMatchObject({ streak: 7, tokens: 1, next: { days: 14, rewardNgn: "20.00", remaining: 7 } });
    await recordActivity({ userId: u.id, kind: "game", refId: crypto.randomUUID(), label: "More" });
    expect(await db.$count(creditEntries)).toBe(1);
    expect(await db.$count(userAchievements)).toBe(1);
    expect(await db.$count(notifications, eq(notifications.type, "achievement.milestone"))).toBe(1);
  });

  it("does not pay the same milestone again for a second streak", async () => {
    const u = await createUser({ isStudent: true });
    await learn(u.id, 20, 14);
    await learn(u.id, 6, 0);
    expect((await engagementSummary(u.id)).streak).toBe(7);
    expect(await creditBalance(u.id)).toBe("10.00");
  });

  it("uses the rewards the Super Admin sets, and only staff with permission can set them", async () => {
    const admin = await createUser({ adminRole: "super" });
    const mod = await createUser({ adminRole: "moderator" });
    const before = { days: 14, title: "Two Weeks Strong", rewardNgn: "20.00", protectionTokens: 0, badgeKey: "two_weeks", active: true, isNew: false };
    await expect(saveMilestone({ id: mod.id, adminRole: "moderator" }, { ...before, rewardNgn: "9000.00" })).rejects.toThrow(/permission/i);
    await saveMilestone(boss(admin.id), { ...before, rewardNgn: "35.00" });
    try {
      const u = await createUser({ isStudent: true });
      await learn(u.id, 13, 0);
      expect(await creditBalance(u.id)).toBe("45.00");
    } finally {
      await saveMilestone(boss(admin.id), before);
    }
  });

  it("keeps the ledger append-only and refuses to overspend, even from raw SQL", async () => {
    const u = await createUser({ isStudent: true });
    const e = await issueCredit({ userId: u.id, amountNgn: "30.00", type: "promotional", source: "test", reason: "x", idempotencyKey: "k1" });
    await expect(db.execute(sql`update credit_entries set amount_ngn = 9999 where id = ${e!.id}`)).rejects.toThrow();
    await expect(db.execute(sql`delete from credit_entries where id = ${e!.id}`)).rejects.toThrow();
    await expect(db.execute(sql`insert into credit_entries (user_id, amount_ngn, type, status, source, reason, idempotency_key) values (${u.id}, -31, 'reward_redemption', 'available', 'reward', 'x', 'k2')`)).rejects.toThrow();
    const spend = (k: string) => db.transaction((tx) => spendCredit(tx, { userId: u.id, amountNgn: "20.00", type: "reward_redemption", source: "reward", reason: "x", referenceType: "t", referenceId: crypto.randomUUID(), idempotencyKey: k }));
    const r = await Promise.allSettled([spend("s1"), spend("s2")]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await creditSummary(u.id)).toEqual({ available: "10.00", earned: "30.00", spent: "20.00" });
  });

  it("expires only what was not spent, once", async () => {
    const u = await createUser({ isStudent: true });
    await issueCredit({ userId: u.id, amountNgn: "100.00", type: "promotional", source: "test", reason: "x", idempotencyKey: "a", expiresAt: new Date(Date.now() - 1000) });
    await issueCredit({ userId: u.id, amountNgn: "50.00", type: "promotional", source: "test", reason: "x", idempotencyKey: "b" });
    await db.transaction((tx) => spendCredit(tx, { userId: u.id, amountNgn: "60.00", type: "redemption", source: "product", reason: "x", referenceType: "t", referenceId: crypto.randomUUID(), idempotencyKey: "c" }));
    await expireCredits();
    await expireCredits();
    expect(await creditBalance(u.id)).toBe("50.00");
  });
});

describe("streak protection", () => {
  it("covers a missed yesterday by itself, tells the student, and never twice in a row", async () => {
    const u = await createUser({ isStudent: true });
    await learn(u.id, 8, 2); // seven days, which earns a token, then yesterday missed
    expect((await engagementSummary(u.id)).streak).toBe(0);
    expect(await autoProtectStreaks()).toBe(1);
    expect(await autoProtectStreaks()).toBe(0);
    expect(await engagementSummary(u.id)).toMatchObject({ streak: 7, tokens: 0, atRisk: true });
    await recordActivity({ userId: u.id, kind: "game", refId: crypto.randomUUID(), label: "Round" });
    expect((await engagementSummary(u.id)).streak).toBe(8);
  });

  it("can be used by hand when automatic protection is off", async () => {
    const u = await createUser({ isStudent: true });
    await learn(u.id, 8, 2);
    await db.update(streakStates).set({ autoProtect: false }).where(eq(streakStates.userId, u.id));
    expect(await autoProtectStreaks()).toBe(0);
    expect((await engagementSummary(u.id)).repair).toMatchObject({ day: back(1), streak: 7 });
    expect(await protectNow(u.id)).toEqual({ streak: 7 });
    await expect(protectNow(u.id)).rejects.toThrow(/no protection tokens/);
  });

  it("keeps the holding limit and the monthly limit, and its history cannot be edited", async () => {
    const admin = await createUser({ adminRole: "super" });
    const u = await createUser({ isStudent: true });
    expect(await db.transaction((tx) => addProtection(tx, { userId: u.id, count: 9, reason: "admin", idempotencyKey: "x" }))).toBe(3);
    await learn(u.id, 4, 2);
    for (const n of [1, 2]) await db.insert(streakProtectionEntries).values({ userId: u.id, delta: -1, reason: "used_manual", day: back(1).slice(0, 8) + `0${n}`, idempotencyKey: `m${n}` });
    await expect(protectNow(u.id)).rejects.toThrow(/month's limit/);
    await expect(db.execute(sql`update streak_protection_entries set delta = 5`)).rejects.toThrow();
    await expect(db.execute(sql`update streak_states set protection_tokens = -1 where user_id = ${u.id}`)).rejects.toThrow();
    await adjustTokens(boss(admin.id), u.id, -1, "Correction after a mistake");
    expect((await engagementSummary(u.id)).tokens).toBe(2);
  });

  it("staff can remove a fraudulent day, and the streak is counted again", async () => {
    const admin = await createUser({ adminRole: "super" });
    const u = await createUser({ isStudent: true });
    await learn(u.id, 4, 0);
    await removeActivityDay(boss(admin.id), u.id, back(2), "Shared account");
    expect(await engagementSummary(u.id)).toMatchObject({ streak: 2, totalDays: 4 });
  });
});

describe("who can author challenges", () => {
  it("refuses free tutors in the service and in the database", async () => {
    const free = await createUser({ roles: ["tutor"] });
    await expect(createChallenge(free.id, quiz())).rejects.toThrow(/paid tutor plans/);
    const raw = (status: string, official = false) => db.execute(sql`insert into challenges (creator_id, title, category, scheduled_for, time_limit_seconds, status, official) values (${free.id}, 'x', 'Maths', ${today}, 300, ${status}::challenge_status, ${official})`);
    for (const st of ["draft", "in_review", "published"]) await expect(raw(st)).rejects.toThrow();
    await expect(raw("published", true)).rejects.toThrow();
    expect(await db.$count(challenges)).toBe(0);
  });

  it("stops a tutor managing challenges when their paid plan ends", async () => {
    const t = await createUser({ roles: ["tutor"] });
    const plan = await givePlan(t.id);
    const c = await createChallenge(t.id, quiz());
    await db.execute(sql`update subscriptions set status = 'expired' where id = ${plan.id}`);
    await expect(updateChallenge(t.id, c.id, quiz({ title: "New title" }))).rejects.toThrow(/paid tutor plans/);
    await expect(submitForReview(t.id, c.id)).rejects.toThrow(/paid tutor plans/);
    await expect(archiveChallenge(t.id, c.id)).rejects.toThrow(/paid tutor plans/);
    await expect(db.execute(sql`update challenges set title = 'hack' where id = ${c.id}`)).rejects.toThrow();
  });

  it("no tutor challenge is published without someone else's approval, admins included", async () => {
    const t = await createUser({ roles: ["tutor"], adminRole: "super" });
    const other = await createUser({ adminRole: "super" });
    await givePlan(t.id, "premium_plus");
    const c = await createChallenge(t.id, quiz());
    expect((await submitForReview(t.id, c.id)).status).toBe("in_review");
    await expect(reviewChallenge(t.id, c.id, "approve")).rejects.toThrow();
    await expect(db.execute(sql`update challenges set status = 'published' where id = ${c.id}`)).rejects.toThrow();
    expect((await reviewChallenge(other.id, c.id, "approve")).status).toBe("published");
  });

  it("applies the monthly limit, and free tutors can never be switched on", async () => {
    const admin = await createUser({ adminRole: "super" });
    const t = await createUser({ roles: ["tutor"] });
    await givePlan(t.id);
    await saveEntitlement(boss(admin.id), { planCode: "premium", feature: "challenge.create", allowed: true, monthlyLimit: 1 });
    try {
      await createChallenge(t.id, quiz());
      await expect(createChallenge(t.id, quiz({ category: "English" }))).rejects.toThrow(/used them all/);
      await expect(saveEntitlement(boss(admin.id), { planCode: "free", feature: "challenge.create", allowed: true, monthlyLimit: null })).rejects.toThrow();
    } finally {
      await saveEntitlement(boss(admin.id), { planCode: "premium", feature: "challenge.create", allowed: true, monthlyLimit: 8 });
    }
  });

  it("only staff with the permission write official challenges", async () => {
    const mod = await createUser({ adminRole: "moderator" });
    await expect(staffSaveChallenge({ id: mod.id, adminRole: "moderator" }, null, quiz())).rejects.toThrow(/permission/i);
  });
});

describe("daily challenge", () => {
  it("builds one valid challenge per level and day, however many ask at once", async () => {
    const ids = await Promise.all([1, 2, 3, 4].map(() => ensureDailyChallenge("primary")));
    expect(new Set(ids).size).toBe(1);
    const qs = await db.select().from(questions).where(eq(questions.challengeId, ids[0]!));
    expect(qs.length).toBeGreaterThanOrEqual(3);
    for (const x of qs) {
      expect(x.options.some((o) => o.key === x.correctKey)).toBe(true);
      expect(new Set(x.options.map((o) => o.text)).size).toBe(x.options.length);
    }
  });

  it("prefers a staff challenge that matches the student's interests", async () => {
    const admin = await createUser({ adminRole: "super" });
    const u = await createUser({ isStudent: true });
    const p = await learningProfile(u.id);
    const auto = await todaysChallenge(u, { ...p, level: "tertiary", interests: ["Physics"] });
    expect(auto.main?.creatorId).toBeNull();
    const c = await staffSaveChallenge(boss(admin.id), null, quiz({ category: "Physics", level: "tertiary" }));
    await staffPublish(boss(admin.id), c.id);
    expect((await todaysChallenge(u, { ...p, level: "tertiary", interests: ["Physics"] })).main?.id).toBe(c.id);
    expect((await todaysChallenge(u, { ...p, level: "tertiary", interests: ["Biology"] })).main?.creatorId).toBeNull();
  });
});

describe("games", () => {
  const solve = async (id: string) => (await db.query.gameSessions.findFirst({ where: eq(gameSessions.id, id) }))!.items.map((i) => i.answer);

  it("never sends the answers, marks on the server, and counts a pass once", async () => {
    const u = await createUser({ isStudent: true });
    const r = await startGame(u.id, "maths_sprint", "primary");
    expect(JSON.stringify(r)).not.toMatch(/answer/);
    const right = await solve(r.id);
    await db.update(gameSessions).set({ startedAt: new Date(Date.now() - 30_000) }).where(eq(gameSessions.id, r.id));
    const out = await finishGame(u.id, r.id, right);
    expect(out).toMatchObject({ score: r.items.length, qualified: true, newDay: true, streak: 1 });
    await expect(finishGame(u.id, r.id, right)).rejects.toThrow(/already been marked/);
  });

  it("does not count robots, late answers, failed rounds or somebody else's round", async () => {
    const u = await createUser({ isStudent: true });
    const v = await createUser({ isStudent: true });
    const fast = await startGame(u.id, "states_capitals", null);
    await expect(finishGame(v.id, fast.id, [])).rejects.toThrow(/not found/);
    expect(await finishGame(u.id, fast.id, await solve(fast.id))).toMatchObject({ qualified: false });
    const late = await startGame(u.id, "element_match", null);
    await db.update(gameSessions).set({ startedAt: new Date(Date.now() - 300_000), deadlineAt: new Date(Date.now() - 60_000) }).where(eq(gameSessions.id, late.id));
    expect(await finishGame(u.id, late.id, await solve(late.id))).toMatchObject({ late: true, score: 0, qualified: false });
    const wrong = await startGame(u.id, "word_builder", "tertiary");
    await db.update(gameSessions).set({ startedAt: new Date(Date.now() - 30_000) }).where(eq(gameSessions.id, wrong.id));
    expect(await finishGame(u.id, wrong.id, [])).toMatchObject({ qualified: false });
    expect(await db.$count(activityDays)).toBe(0);
  });

  it("makes correct sums at every level", () => {
    for (const lv of ["primary", "junior_secondary", "senior_secondary", "tertiary", "adult"] as const) for (let i = 0; i < 40; i++) expect(Number.isFinite(Number(mathsItem(lv).answer))).toBe(true);
  });
});

describe("rewards", () => {
  const fund = (userId: string, n: string) => issueCredit({ userId, amountNgn: n, type: "promotional", source: "test", reason: "x", idempotencyKey: `f:${userId}` });

  it("unlocks a game for credits, once per press, and only when affordable", async () => {
    const u = await createUser({ isStudent: true });
    await expect(startGame(u.id, "speed_round", null)).rejects.toThrow(/Unlock/);
    const item = (await rewardShelf(u.id)).find((i) => i.kind === "game")!;
    await expect(redeemReward(u.id, item.id, "k")).rejects.toThrow(/enough credits/);
    await fund(u.id, "100.00");
    await Promise.all([redeemReward(u.id, item.id, "k"), redeemReward(u.id, item.id, "k")]);
    expect(await creditBalance(u.id)).toBe("70.00");
    await expect(redeemReward(u.id, item.id, "k2")).rejects.toThrow(/already have/);
    expect((await gameLocks(u.id)).get("speed_round")?.unlocked).toBe(true);
    await expect(startGame(u.id, "speed_round", null)).resolves.toBeTruthy();
  });

  it("refunds an opportunity staff cannot arrange, and will not sell a token past the limit", async () => {
    const admin = await createUser({ adminRole: "super" });
    const u = await createUser({ isStudent: true });
    await fund(u.id, "500.00");
    await saveRewardItem(boss(admin.id), { kind: "opportunity", name: "Mentor call (test)", description: "Fifteen minutes with a scientist.", costNgn: "200.00", perUserLimit: 1, stock: 1, active: true });
    const item = (await db.query.rewardItems.findFirst({ where: eq(rewardItems.name, "Mentor call (test)") }))!;
    try {
      expect((await redeemReward(u.id, item.id, "o")).status).toBe("pending");
      const [r] = await db.execute<{ id: string }>(sql`select id from reward_redemptions where user_id = ${u.id}`).then((x) => x.rows);
      await settleRedemption(boss(admin.id), r.id, "refunded", "No slots this month");
      await expect(settleRedemption(boss(admin.id), r.id, "refunded", "Again please")).rejects.toThrow();
      expect(await creditBalance(u.id)).toBe("500.00");
      await db.transaction((tx) => addProtection(tx, { userId: u.id, count: 3, reason: "admin", idempotencyKey: "full" }));
      const token = (await rewardShelf(u.id)).find((i) => i.kind === "protection")!;
      await expect(redeemReward(u.id, token.id, "t")).rejects.toThrow(/most protection tokens/);
      expect(await creditBalance(u.id)).toBe("500.00");
    } finally {
      await db.execute(sql`delete from reward_redemptions where item_id = ${item.id}`);
      await db.delete(rewardItems).where(eq(rewardItems.id, item.id));
    }
  });
});

describe("reminders", () => {
  const at = (h: number) => new Date(platformDayStart(today).getTime() + h * 3_600_000);

  it("uses the exact wording he asked for", () => {
    expect(MORNING).toEqual({ title: "Good morning!", body: "Your TutorLink streak is waiting. Complete today's challenge and keep your learning momentum going." });
    expect(EVENING).toEqual({ title: "Your streak is almost at risk!", body: "You haven't completed today's learning activity. Don't let your progress stop here." });
  });

  it("sends one in the morning and one in the evening, in the student's own timezone, and none once done", async () => {
    const lagos = await createUser({ isStudent: true });
    const london = await createUser({ isStudent: true });
    const done = await createUser({ isStudent: true });
    await db.update(users).set({ timezone: "America/New_York" }).where(eq(users.id, london.id));
    for (const u of [lagos, london]) await learn(u.id, 1, 1);
    await learn(done.id, 1, 0);
    expect(await sendStreakReminders(at(5))).toEqual({ morning: 0, evening: 0 });
    expect(await sendStreakReminders(at(8.2))).toEqual({ morning: 1, evening: 0 });
    expect(await sendStreakReminders(at(8.5))).toEqual({ morning: 0, evening: 0 });
    expect(await sendStreakReminders(at(14.2))).toEqual({ morning: 1, evening: 0 }); // New York is five or six hours behind Lagos
    expect(await sendStreakReminders(at(19.2))).toEqual({ morning: 0, evening: 1 });
    const mine = await db.select({ t: notifications.type }).from(notifications).where(eq(notifications.userId, done.id));
    expect(mine.filter((n) => n.t.startsWith("streak."))).toHaveLength(0);
  });

  it("respects a switched-off reminder", async () => {
    const u = await createUser({ isStudent: true });
    await learn(u.id, 1, 1);
    await learningProfile(u.id);
    await db.update(learningProfiles).set({ morningReminder: false }).where(eq(learningProfiles.userId, u.id));
    expect(await sendStreakReminders(at(8.2))).toEqual({ morning: 0, evening: 0 });
  });
});

describe("push", () => {
  const sub = (n: number) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: "B".repeat(87), auth: "A".repeat(22) });

  it("accepts only real push services", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.test/x", "nope"]) expect(isPushEndpoint(bad)).toBe(false);
  });

  it("makes one key pair, keeps the private half encrypted, and signs with it", async () => {
    const k = await vapidKeys();
    expect(k.publicKey).toHaveLength(87);
    const { rows } = await db.execute<{ v: string }>(sql`select value::text as v from platform_settings where key = 'push.vapid'`);
    expect(rows[0].v).toContain(k.publicKey);
    expect(rows[0].v).not.toContain(k.privateKey);
    const webpush = await import("web-push");
    expect(webpush.getVapidHeaders("https://fcm.googleapis.com", "https://tutorlink.example", k.publicKey, k.privateKey, "aes128gcm").Authorization).toContain(k.publicKey);
  });

  it("sends each notification once, respects preferences and forgets dead devices", async () => {
    const u = await createUser({ isStudent: true });
    await subscribePush(u.id, sub(1));
    await subscribePush(u.id, sub(2));
    await learn(u.id, 6, 0);
    const seen: string[] = [];
    const r = await flushPushQueue({ send: async (s, payload) => { if (s.endpoint.endsWith("2")) throw Object.assign(new Error("gone"), { statusCode: 410 }); seen.push(JSON.parse(payload).title); } });
    expect(r.sent).toBe(1);
    expect(seen).toHaveLength(1);
    expect(await db.$count(pushSubscriptions)).toBe(1);
    expect(await flushPushQueue({ send: async () => { throw new Error("should not send"); } })).toEqual({ sent: 0, failed: 0, skipped: 0 });
  });
});

describe("privacy", () => {
  it("shows minors by nickname only, hides those who ask, and never gives a public page for them", async () => {
    const child = await createUser({ isStudent: true, name: "Amaka Secret" });
    const adult = await createUser({ isStudent: true, name: "Bola Adult" });
    const shy = await createUser({ isStudent: true, name: "Chidi Hidden" });
    await db.insert(learners).values({ kind: "self", userId: child.id, fullName: "Amaka Secret", dateOfBirth: `${Number(today.slice(0, 4)) - 12}-01-01`, createdBy: child.id });
    for (const u of [child, adult, shy]) {
      await learn(u.id, 1, 0);
      await learningProfile(u.id);
    }
    const base = { level: "junior_secondary" as const, interests: [], alias: "Bright Comet 12", showAchievements: true };
    await expect(saveLearningProfile(child.id, { ...base, visibility: "name" })).rejects.toThrow(/under 18/);
    await expect(saveLearningProfile(adult.id, { ...base, alias: "call 08012345678", visibility: "alias" })).rejects.toThrow(/nickname/);
    await saveLearningProfile(shy.id, { ...base, visibility: "hidden" });
    const rows = await board("streak", null);
    expect(rows.map((r) => r.userId).sort()).toEqual([child.id, adult.id].sort());
    expect(rows.find((r) => r.userId === child.id)!.name).not.toMatch(/Amaka|Secret/);
    expect(rows.find((r) => r.userId === adult.id)!.name).toMatch(/Bola/);
    expect(await publicAchievements((await learningProfile(shy.id)).handle)).toBeNull();
    expect((await publicAchievements((await learningProfile(child.id)).handle))!.name).not.toMatch(/Amaka/);
    for (const k of ["credits", "challenges", "weekly", "monthly"] as const) await board(k, "junior_secondary");
  });

  it("the database hides one student's activity from another", async () => {
    const a = await createUser({ isStudent: true });
    const b = await createUser({ isStudent: true });
    await learn(a.id, 1, 0);
    const [{ n }] = await asMember(b.id, (tx) => tx.select({ n: count() }).from(activityEvents));
    expect(n).toBe(0);
    const [{ m }] = await asMember(a.id, (tx) => tx.select({ m: count() }).from(activityDays).where(and(eq(activityDays.userId, a.id))));
    expect(m).toBe(2);
  });

  it("removing a person removes their activity and protection history with them", async () => {
    const u = await createUser({ isStudent: true });
    await learn(u.id, 2, 0);
    await db.transaction((tx) => addProtection(tx, { userId: u.id, count: 1, reason: "admin", idempotencyKey: "x" }));
    await db.delete(users).where(eq(users.id, u.id));
    expect(await db.$count(activityEvents)).toBe(0);
    expect(await db.$count(streakProtectionEntries)).toBe(0);
  });
});
