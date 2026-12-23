import "server-only";
import { randomInt } from "node:crypto";
import { and, count, eq, lt, isNull, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { gameSessions, questionBank, rewardItems, rewardRedemptions } from "@/db/schema";
import { ELEMENTS, STATES, WORDS } from "@/data/learning-facts";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { getSetting } from "@/lib/settings";
import { platformDay } from "@/lib/time";
import { levelGroup, recordActivity, type LevelGroup } from "./engagement";

/**
 * Educational games. The server deals every round and keeps the answers; the browser only gets
 * prompts and sends back what was typed or chosen. A round counts towards the streak when enough
 * answers are right and it took a human amount of time. Rounds per day are limited.
 */

export type GameItem = { prompt: string; options: string[] | null; answer: string };
export type GameKey = "maths_sprint" | "word_builder" | "element_match" | "states_capitals" | "speed_round";
export const GAMES: Record<GameKey, { name: string; description: string; subject: string; items: number; seconds: number; icon: string }> = {
  maths_sprint: { name: "Maths sprint", description: "Ten sums at your level against the clock.", subject: "Mathematics", items: 10, seconds: 120, icon: "calculator" },
  word_builder: { name: "Word builder", description: "Unscramble the letters using the clue.", subject: "English", items: 8, seconds: 180, icon: "letters" },
  element_match: { name: "Element match", description: "Match chemical elements to their symbols.", subject: "Chemistry", items: 10, seconds: 90, icon: "flask" },
  states_capitals: { name: "States and capitals", description: "How well do you know Nigeria's 36 states?", subject: "Geography", items: 10, seconds: 100, icon: "map" },
  speed_round: { name: "Exam speed round", description: "Fast mixed questions at your level.", subject: "Mixed", items: 10, seconds: 100, icon: "bolt" },
};
export const GAME_KEYS = Object.keys(GAMES) as GameKey[];
export const isGame = (k: string): k is GameKey => k in GAMES;

const pick = <T>(xs: readonly T[]) => xs[randomInt(xs.length)];
function shuffle<T>(xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const between = (lo: number, hi: number) => randomInt(lo, hi + 1);

/** One sum with a whole-number answer. */
export function mathsItem(level: LevelGroup): GameItem {
  const op = pick(level === "primary" ? ["+", "−", "×"] : level === "junior_secondary" ? ["×", "÷", "%", "x"] : ["%", "x", "²", "seq", "×"]);
  if (op === "+") {
    const [a, b] = [between(11, 89), between(11, 89)];
    return { prompt: `${a} + ${b}`, options: null, answer: String(a + b) };
  }
  if (op === "−") {
    const [a, b] = [between(50, 99), between(11, 49)];
    return { prompt: `${a} − ${b}`, options: null, answer: String(a - b) };
  }
  if (op === "÷") {
    const [q, d] = [between(6, 25), between(3, 12)];
    return { prompt: `${q * d} ÷ ${d}`, options: null, answer: String(q) };
  }
  if (op === "%") {
    const p = pick([5, 10, 15, 20, 25, 40, 75]);
    const n = between(2, 30) * 20;
    return { prompt: `${p}% of ${n}`, options: null, answer: String((p * n) / 100) };
  }
  if (op === "x") {
    const [m, x, c] = [between(2, 9), between(2, 15), between(1, 30)];
    return { prompt: `If ${m}x + ${c} = ${m * x + c}, what is x?`, options: null, answer: String(x) };
  }
  if (op === "²") {
    const a = between(11, 25);
    return { prompt: `${a}²`, options: null, answer: String(a * a) };
  }
  if (op === "seq") {
    const [a, d] = [between(1, 20), between(3, 12)];
    return { prompt: `Next number: ${[0, 1, 2, 3].map((i) => a + d * i).join(", ")}, …`, options: null, answer: String(a + d * 4) };
  }
  const [a, b] = level === "primary" ? [between(2, 12), between(2, 12)] : [between(11, 29), between(3, 12)];
  return { prompt: `${a} × ${b}`, options: null, answer: String(a * b) };
}

function scramble(word: string): string {
  for (let i = 0; i < 20; i++) {
    const s = shuffle(word.split("")).join("");
    if (s !== word) return s;
  }
  return word.split("").reverse().join("");
}

function choices(right: string, pool: string[], n = 4): string[] {
  const wrong = shuffle(pool.filter((p) => p !== right)).slice(0, n - 1);
  return shuffle([right, ...wrong]);
}

async function deal(game: GameKey, level: LevelGroup): Promise<GameItem[]> {
  const n = GAMES[game].items;
  if (game === "maths_sprint") {
    const seen = new Map<string, GameItem>();
    while (seen.size < n) {
      const it = mathsItem(level);
      seen.set(it.prompt, it);
    }
    return [...seen.values()];
  }
  if (game === "word_builder") {
    const band = level === "primary" ? "primary" : level === "tertiary" || level === "adult" ? "adult" : "secondary";
    return shuffle(WORDS[band]).slice(0, n).map(([w, clue]) => ({ prompt: `${scramble(w).toUpperCase()}: ${clue}`, options: null, answer: w }));
  }
  if (game === "element_match") {
    const pool = level === "primary" || level === "junior_secondary" ? ELEMENTS.slice(0, 20) : ELEMENTS;
    return shuffle(pool).slice(0, n).map(([name, sym], i) => (i % 2 ? { prompt: `Which element has the symbol ${sym}?`, options: choices(name, pool.map((e) => e[0])), answer: name } : { prompt: `What is the symbol for ${name.toLowerCase()}?`, options: choices(sym, pool.map((e) => e[1])), answer: sym }));
  }
  if (game === "states_capitals") {
    return shuffle(STATES).slice(0, n).map(([state, cap]) => ({ prompt: `What is the capital of ${state} State?`, options: choices(cap, STATES.map((s) => s[1])), answer: cap }));
  }
  const rows = await db.select().from(questionBank).where(and(eq(questionBank.level, level), eq(questionBank.active, true))).orderBy(sql`random()`).limit(n);
  if (rows.length < n) throw new DomainError("This game needs more questions at your level. Try another one.");
  return rows.map((r) => ({ prompt: r.prompt, options: shuffle(r.options.map((o) => o.text)), answer: r.options.find((o) => o.key === r.correctKey)!.text }));
}

/** Games that must be unlocked with credits, and whether this person has. */
export async function gameLocks(userId: string | null): Promise<Map<string, { itemId: string; costNgn: string; unlocked: boolean }>> {
  const items = await db.select().from(rewardItems).where(and(eq(rewardItems.kind, "game"), eq(rewardItems.active, true)));
  const mine = userId ? new Set((await db.select({ id: rewardRedemptions.itemId }).from(rewardRedemptions).where(and(eq(rewardRedemptions.userId, userId), eq(rewardRedemptions.status, "fulfilled")))).map((r) => r.id)) : new Set<string>();
  return new Map(items.filter((i) => i.payload.game).map((i) => [i.payload.game!, { itemId: i.id, costNgn: i.costNgn, unlocked: mine.has(i.id) }]));
}

export type DealtRound = { id: string; game: GameKey; items: { prompt: string; options: string[] | null }[]; deadlineAt: string };

export async function startGame(userId: string, game: string, level: string | null): Promise<DealtRound> {
  if (!isGame(game)) throw new DomainError("Game not found.");
  const lock = (await gameLocks(userId)).get(game);
  if (lock && !lock.unlocked) throw new DomainError("Unlock this game with credits first.");
  if (!(await rateLimit(`game:${userId}`, 40, 3600))) throw new DomainError("That is a lot of rounds. Take a short break.");
  const day = platformDay();
  const cap = await getSetting("engagement.games_per_day");
  const lv = levelGroup(level);
  const items = await deal(game, lv);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`game:${userId}`}))`);
    const [{ n }] = await tx.select({ n: count() }).from(gameSessions).where(and(eq(gameSessions.userId, userId), eq(gameSessions.day, day), eq(gameSessions.game, game)));
    if (n >= cap) throw new DomainError(`You have played all ${cap} rounds of this game for today.`);
    const deadlineAt = new Date(Date.now() + GAMES[game].seconds * 1000);
    const [row] = await tx.insert(gameSessions).values({ userId, game, level: lv, items, day, maxScore: items.length, deadlineAt }).returning({ id: gameSessions.id });
    return { id: row.id, game, items: items.map(({ prompt, options }) => ({ prompt, options })), deadlineAt: deadlineAt.toISOString() };
  });
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "");
/** Even fast readers need about this long per answer. */
const MIN_MS_PER_ITEM = 900;

export type RoundResult = { score: number; maxScore: number; qualified: boolean; newDay: boolean; streak: number; late: boolean; answers: { prompt: string; yours: string; answer: string; correct: boolean }[] };

export async function finishGame(userId: string, sessionId: string, given: string[]): Promise<RoundResult> {
  const passPct = await getSetting("engagement.game_pass_pct");
  return db.transaction(async (tx: Tx) => {
    const [g] = await tx.select().from(gameSessions).where(and(eq(gameSessions.id, sessionId), eq(gameSessions.userId, userId))).for("update");
    if (!g) throw new DomainError("Round not found.");
    if (g.finishedAt) throw new DomainError("This round has already been marked.");
    const now = new Date();
    const late = now.getTime() > g.deadlineAt.getTime() + 5000;
    const answers = g.items.map((it, i) => {
      const yours = String(given[i] ?? "").slice(0, 60);
      return { prompt: it.prompt, yours, answer: it.answer, correct: !late && norm(yours) === norm(it.answer) };
    });
    const score = answers.filter((a) => a.correct).length;
    const human = now.getTime() - g.startedAt.getTime() >= g.items.length * MIN_MS_PER_ITEM;
    const qualified = human && !late && score * 100 >= g.items.length * passPct;
    await tx.update(gameSessions).set({ finishedAt: now, score, qualified }).where(eq(gameSessions.id, g.id));
    const r = qualified ? await recordActivity({ userId, kind: "game", refId: g.id, label: `${GAMES[g.game as GameKey]?.name ?? "Game"}: ${score}/${g.items.length}` }, tx) : { newDay: false, streak: 0 };
    return { score, maxScore: g.items.length, qualified, newDay: r.newDay, streak: r.streak, late, answers };
  });
}

/** Daily: drop unfinished rounds and old answer sheets. */
export async function cleanGames(): Promise<number> {
  const r = await db.delete(gameSessions).where(and(isNull(gameSessions.finishedAt), lt(gameSessions.startedAt, new Date(Date.now() - 2 * 86_400_000)))).returning({ id: gameSessions.id });
  return r.length;
}
