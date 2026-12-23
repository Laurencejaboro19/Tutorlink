import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { creditEntries } from "@/db/schema";
import { fromKobo, toKobo, type Ngn } from "@/lib/money";
import { DomainError } from "@/lib/result";

/**
 * Platform credit ledger. Balances are never stored as an editable number —
 * they are the sum of `available` entries. Every entry carries an idempotency
 * key so a replayed event cannot credit twice. Credits are not cash and are
 * only redeemable for platform benefits (bookings, reward items, marketplace products).
 * One credit is worth ₦1 of discount. A database trigger refuses edits, deletes and overspending.
 */

export async function creditBalance(userId: string, tx?: Tx): Promise<Ngn> {
  const exec = tx ?? db;
  const [row] = await exec
    .select({ sum: sql<string>`coalesce(sum(${creditEntries.amountNgn}), 0)` })
    .from(creditEntries)
    .where(and(eq(creditEntries.userId, userId), eq(creditEntries.status, "available")));
  return fromKobo(toKobo(row?.sum ?? "0"));
}

export async function issueCredit(
  input: {
    userId: string;
    amountNgn: Ngn;
    type: "referral" | "challenge_reward" | "leaderboard_reward" | "promotional" | "adjustment" | "streak_reward";
    source: string;
    reason: string;
    referenceType?: string;
    referenceId?: string;
    idempotencyKey: string;
    expiresAt?: Date | null;
    createdBy?: string | null;
  },
  tx?: Tx,
) {
  if (toKobo(input.amountNgn) <= 0n) throw new DomainError("Credit amount must be positive.");
  const exec = tx ?? db;
  const [row] = await exec
    .insert(creditEntries)
    .values({
      userId: input.userId,
      amountNgn: input.amountNgn,
      type: input.type,
      status: "available",
      source: input.source,
      reason: input.reason,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      idempotencyKey: input.idempotencyKey,
      expiresAt: input.expiresAt ?? null,
      createdBy: input.createdBy ?? null,
    })
    .onConflictDoNothing({ target: creditEntries.idempotencyKey })
    .returning();
  return row ?? null; // null = already issued (idempotent)
}

/**
 * Redeem credits against a booking. Must run inside the booking transaction so
 * the balance check and the debit are atomic (row lock on the user's entries via
 * SELECT ... FOR UPDATE pattern on an advisory lock).
 */
export async function redeemCredit(
  tx: Tx,
  input: { userId: string; amountNgn: Ngn; bookingId: string; idempotencyKey: string },
) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"credits:" + input.userId}))`);
  const balance = await creditBalance(input.userId, tx);
  if (toKobo(balance) < toKobo(input.amountNgn)) throw new DomainError("Insufficient credit balance.");
  const [row] = await tx
    .insert(creditEntries)
    .values({
      userId: input.userId,
      amountNgn: fromKobo(-toKobo(input.amountNgn)),
      type: "redemption",
      status: "available",
      source: "booking",
      reason: "Applied to booking",
      referenceType: "booking",
      referenceId: input.bookingId,
      idempotencyKey: input.idempotencyKey,
    })
    .onConflictDoNothing({ target: creditEntries.idempotencyKey })
    .returning();
  return row ?? null;
}

/** Reverse a redemption (e.g. booking expired unpaid or refunded). */
export async function reverseRedemption(tx: Tx, input: { userId: string; amountNgn: Ngn; bookingId: string; idempotencyKey: string; reason: string }) {
  const [row] = await tx
    .insert(creditEntries)
    .values({
      userId: input.userId,
      amountNgn: input.amountNgn,
      type: "reversal",
      status: "available",
      source: "booking",
      reason: input.reason,
      referenceType: "booking",
      referenceId: input.bookingId,
      idempotencyKey: input.idempotencyKey,
    })
    .onConflictDoNothing({ target: creditEntries.idempotencyKey })
    .returning();
  return row ?? null;
}

export const formatCredits = (amount: Ngn) => Number(amount).toLocaleString("en-NG", { maximumFractionDigits: 2 });

/** Spend credits on something other than a booking (a reward item, a marketplace order). */
export async function spendCredit(tx: Tx, input: { userId: string; amountNgn: Ngn; type: "redemption" | "reward_redemption"; source: "reward" | "product"; reason: string; referenceType: string; referenceId: string; idempotencyKey: string }) {
  if (toKobo(input.amountNgn) <= 0n) throw new DomainError("Credit amount must be positive.");
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"credits:" + input.userId}))`);
  if (toKobo(await creditBalance(input.userId, tx)) < toKobo(input.amountNgn)) throw new DomainError("You do not have enough credits for that.");
  const [row] = await tx
    .insert(creditEntries)
    .values({ ...input, amountNgn: fromKobo(-toKobo(input.amountNgn)), status: "available" })
    .onConflictDoNothing({ target: creditEntries.idempotencyKey })
    .returning();
  return row ?? null;
}

/** Give back credits spent through `spendCredit`. */
export async function returnCredit(tx: Tx, input: { userId: string; amountNgn: Ngn; source: "reward" | "product"; reason: string; referenceType: string; referenceId: string; idempotencyKey: string; createdBy?: string | null }) {
  const [row] = await tx.insert(creditEntries).values({ ...input, type: "reversal", status: "available" }).onConflictDoNothing({ target: creditEntries.idempotencyKey }).returning();
  return row ?? null;
}

export type CreditSummary = { available: Ngn; earned: Ngn; spent: Ngn };

/** Wallet totals: earned counts everything ever credited and kept; spent is what went on benefits (net of returns). */
export async function creditSummary(userId: string, exec: Tx | typeof db = db): Promise<CreditSummary> {
  const [r] = await exec
    .select({
      available: sql<string>`coalesce(sum(${creditEntries.amountNgn}), 0)`,
      earned: sql<string>`coalesce(sum(${creditEntries.amountNgn}) filter (where ${creditEntries.amountNgn} > 0 and ${creditEntries.type} <> 'reversal'), 0)`,
      spent: sql<string>`coalesce(-sum(${creditEntries.amountNgn}) filter (where ${creditEntries.type} in ('redemption', 'reward_redemption') or (${creditEntries.type} = 'reversal' and ${creditEntries.source} in ('booking', 'reward', 'product'))), 0)`,
    })
    .from(creditEntries)
    .where(and(eq(creditEntries.userId, userId), eq(creditEntries.status, "available")));
  return { available: fromKobo(toKobo(r?.available ?? "0")), earned: fromKobo(toKobo(r?.earned ?? "0")), spent: fromKobo(toKobo(r?.spent ?? "0")) };
}

/**
 * Daily: credits past their expiry date leave the balance. Spending always uses the credits that
 * expire soonest, so only the unspent part of an expired entry is taken, as a new ledger row.
 */
export async function expireCredits(now = new Date()): Promise<number> {
  const due = await db
    .selectDistinct({ userId: creditEntries.userId })
    .from(creditEntries)
    .where(and(eq(creditEntries.status, "available"), sql`${creditEntries.expiresAt} <= ${now}`, sql`${creditEntries.amountNgn} > 0`, sql`not exists (select 1 from credit_entries x where x.idempotency_key = 'expire:' || ${creditEntries.id}::text)`))
    .limit(500);
  let n = 0;
  for (const { userId } of due) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"credits:" + userId}))`);
      const rows = await tx.select().from(creditEntries).where(and(eq(creditEntries.userId, userId), eq(creditEntries.status, "available")));
      const gifts = rows.filter((r) => toKobo(r.amountNgn) > 0n && r.type !== "reversal").sort((a, b) => (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity));
      let used = -rows.filter((r) => toKobo(r.amountNgn) < 0n || r.type === "reversal").reduce((s, r) => s + toKobo(r.amountNgn), 0n);
      const done = new Set(rows.map((r) => r.idempotencyKey));
      for (const g of gifts) {
        const amount = toKobo(g.amountNgn);
        const eaten = used < amount ? (used > 0n ? used : 0n) : amount;
        used -= eaten;
        const left = amount - eaten;
        if (!g.expiresAt || g.expiresAt > now || done.has(`expire:${g.id}`)) continue;
        await tx
          .insert(creditEntries)
          .values({ userId, amountNgn: fromKobo(-left), type: "adjustment", status: "available", source: "expiry", reason: "Credits expired", referenceType: "credit_entry", referenceId: g.id, idempotencyKey: `expire:${g.id}` })
          .onConflictDoNothing({ target: creditEntries.idempotencyKey });
        if (left > 0n) n++;
      }
    });
  }
  return n;
}

/** Admin reversal of a previously issued credit (fraud). */
export async function reverseCredit(tx: Tx, input: { entryId: string; adminId: string; reason: string }) {
  const entry = await tx.query.creditEntries.findFirst({ where: eq(creditEntries.id, input.entryId) });
  if (!entry) throw new DomainError("Credit entry not found.");
  if (entry.status !== "available" || toKobo(entry.amountNgn) <= 0n) throw new DomainError("Only available positive credits can be reversed.");
  await tx.update(creditEntries).set({ status: "reversed" }).where(eq(creditEntries.id, entry.id));
  const [row] = await tx
    .insert(creditEntries)
    .values({
      userId: entry.userId,
      amountNgn: fromKobo(-toKobo(entry.amountNgn)),
      type: "reversal",
      // The original entry is already excluded from the balance (status = reversed); this row is the
      // append-only audit record of the correction and must not be counted a second time.
      status: "reversed",
      source: "admin",
      reason: input.reason,
      referenceType: "credit_entry",
      referenceId: entry.id,
      idempotencyKey: `reverse:${entry.id}`,
      createdBy: input.adminId,
    })
    .onConflictDoNothing({ target: creditEntries.idempotencyKey })
    .returning();
  return row ?? null;
}
