import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { challenges, learningProfiles, questionBank, questions, users } from "@/db/schema";
import { getSetting } from "@/lib/settings";
import { addDays, formatDate, platformDay, platformDayStart } from "@/lib/time";
import { LEVEL_GROUPS, LEVEL_GROUP_LABEL, levelGroup, type LevelGroup } from "./engagement";
import { listPublishedForDay, type ChallengeCard } from "./challenges";
import { mathsItem } from "./games";

/**
 * Today's Challenge. Each day every level gets one official challenge built from the reviewed
 * question bank: the least recently used questions, on different topics, with one freshly
 * generated sum so no two days are the same. Built a day ahead by the daily job, and on demand
 * if the job has not run. Staff can add their own official challenges beside it.
 */

const CATEGORY = "Today's Challenge";

/** Four options around the right number, always distinct and never negative. */
function numberOptions(answer: number, salt: number) {
  const near = new Set<number>([answer]);
  for (const d of [1, 2, 10, 5, 3, 4, 7]) {
    if (near.size >= 4) break;
    const v = answer + (near.size % 2 ? d : -d);
    if (v >= 0) near.add(v);
  }
  const sorted = [...near].sort((a, b) => a - b);
  const turn = salt % sorted.length;
  const list = [...sorted.slice(turn), ...sorted.slice(0, turn)];
  return { options: list.map((v, i) => ({ key: "ABCD"[i], text: String(v) })), correctKey: "ABCD"[list.indexOf(answer)] };
}

export async function ensureDailyChallenge(level: LevelGroup, day = platformDay()): Promise<string | null> {
  if (!(await getSetting("engagement.auto_daily_challenge"))) return null;
  const existing = await db.query.challenges.findFirst({ where: and(eq(challenges.level, level), eq(challenges.scheduledFor, day), sql`${challenges.creatorId} is null`), columns: { id: true } });
  if (existing) return existing.id;
  const wanted = Math.max(3, Math.min(15, await getSetting("engagement.daily_questions")));
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`daily:${level}:${day}`}))`);
    const again = await tx.query.challenges.findFirst({ where: and(eq(challenges.level, level), eq(challenges.scheduledFor, day), sql`${challenges.creatorId} is null`), columns: { id: true } });
    if (again) return again.id;
    const pool = await tx
      .select()
      .from(questionBank)
      .where(and(eq(questionBank.level, level), eq(questionBank.active, true)))
      .orderBy(sql`${questionBank.lastUsedOn} asc nulls first`, sql`random()`)
      .limit(60);
    if (pool.length < wanted - 1) return null;
    // Spread topics: take the freshest question of each topic first.
    const picked: typeof pool = [];
    const topics = new Set<string>();
    for (const q of pool) {
      if (picked.length >= wanted - 1 || topics.has(q.topic)) continue;
      picked.push(q);
      topics.add(q.topic);
    }
    for (const q of pool) if (picked.length < wanted - 1 && !picked.includes(q)) picked.push(q);
    const sum = mathsItem(level);
    const n = numberOptions(Number(sum.answer), day.length + Number(day.slice(-2)));
    const hard = picked.filter((q) => q.difficulty === "hard").length;
    const easy = picked.filter((q) => q.difficulty === "easy").length;
    const [c] = await tx
      .insert(challenges)
      .values({
        creatorId: null,
        official: true,
        title: `${LEVEL_GROUP_LABEL[level]}: ${formatDate(day)}`,
        description: `${wanted} questions across ${topics.size + 1} topics.`,
        category: CATEGORY,
        level,
        difficulty: hard >= 2 ? "hard" : easy > picked.length / 2 ? "easy" : "medium",
        scheduledFor: day,
        timeLimitSeconds: wanted * 90,
        maxAttempts: 1,
        status: "published",
        publishedAt: new Date(),
      })
      .returning({ id: challenges.id });
    await tx.insert(questions).values([
      ...picked.map((q, i) => ({ challengeId: c.id, position: i + 1, prompt: q.prompt, options: q.options, correctKey: q.correctKey, explanation: q.explanation, points: q.difficulty === "hard" ? 15 : q.difficulty === "easy" ? 5 : 10 })),
      { challengeId: c.id, position: picked.length + 1, prompt: sum.prompt.startsWith("If") || sum.prompt.startsWith("Next") ? sum.prompt : `What is ${sum.prompt}?`, options: n.options, correctKey: n.correctKey, explanation: `The answer is ${sum.answer}.`, points: 10 },
    ]);
    await tx.update(questionBank).set({ lastUsedOn: day }).where(inArray(questionBank.id, picked.map((q) => q.id)));
    return c.id;
  });
}

/** Daily job: today and tomorrow for every level. */
export async function buildDailyChallenges(now = new Date()): Promise<number> {
  let n = 0;
  for (const day of [platformDay(now), platformDay(addDays(platformDayStart(platformDay(now)), 1))]) for (const level of LEVEL_GROUPS) if (await ensureDailyChallenge(level, day)) n++;
  return n;
}

/** The student's challenge for today: an official one at their level, preferring their interests, plus others worth trying. */
export async function todaysChallenge(user: { id: string }, profile: Pick<typeof learningProfiles.$inferSelect, "level" | "interests">): Promise<{ main: ChallengeCard | null; more: ChallengeCard[] }> {
  const level = levelGroup(profile.level);
  await ensureDailyChallenge(level);
  const all = (await listPublishedForDay(platformDay())).filter((c) => c.creatorId !== user.id);
  const mine = all.filter((c) => c.level === null || levelGroup(c.level) === level);
  const likes = new Set(profile.interests.map((i) => i.toLowerCase()));
  const liked = (c: ChallengeCard) => likes.has((c.subjectName ?? c.category).toLowerCase()) || [...likes].some((l) => c.title.toLowerCase().includes(l));
  // A staff challenge on something they like, else the automatic one, else any official one.
  const main = mine.find((c) => c.official && c.creatorId && liked(c)) ?? mine.find((c) => c.official && !c.creatorId) ?? mine.find((c) => c.official) ?? null;
  const more = mine.filter((c) => c.id !== main?.id).sort((a, b) => Number(liked(b)) - Number(liked(a))).slice(0, 4);
  return { main, more };
}

export async function listBank(level: string | null) {
  return db
    .select({ q: questionBank, by: users.fullName })
    .from(questionBank)
    .leftJoin(users, eq(users.id, questionBank.createdBy))
    .where(level && (LEVEL_GROUPS as readonly string[]).includes(level) ? eq(questionBank.level, level as LevelGroup) : undefined)
    .orderBy(asc(questionBank.level), asc(questionBank.topic), asc(questionBank.createdAt))
    .limit(500);
}
