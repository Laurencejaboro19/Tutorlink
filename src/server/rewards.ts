import "server-only";
import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { asMember } from "@/db/member";
import { rewardItems, rewardRedemptions, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { fromKobo, toKobo, ngn } from "@/lib/money";
import { notify } from "@/lib/notify";
import { DomainError } from "@/lib/result";
import { requirePermission, type AdminActor } from "./admin";
import { returnCredit, spendCredit } from "./credits";
import { addProtection } from "./engagement";

/**
 * What credits can be spent on besides sessions and marketplace products: unlocking a game, a
 * streak protection token, a learning resource, or a special opportunity that staff arrange.
 * Price, stock and limits are read from the database at the moment of redemption, never from
 * the browser, and the credit row and the redemption are written together or not at all.
 */

export type RewardItem = typeof rewardItems.$inferSelect;
export const REWARD_KIND_LABEL: Record<RewardItem["kind"], string> = { game: "Game", protection: "Streak protection", resource: "Learning resource", opportunity: "Special opportunity" };

export async function rewardShelf(userId: string) {
  const [items, mine] = await Promise.all([
    db.select().from(rewardItems).where(eq(rewardItems.active, true)).orderBy(asc(rewardItems.costNgn)),
    db.select({ itemId: rewardRedemptions.itemId, n: count() }).from(rewardRedemptions).where(and(eq(rewardRedemptions.userId, userId), ne(rewardRedemptions.status, "refunded"))).groupBy(rewardRedemptions.itemId),
  ]);
  const used = new Map(mine.map((m) => [m.itemId, Number(m.n)]));
  return items.map((i) => ({ ...i, used: used.get(i.id) ?? 0, available: (i.stock === null || i.stock > 0) && (used.get(i.id) ?? 0) < i.perUserLimit }));
}

export async function myRedemptions(userId: string) {
  return asMember(userId, (tx) =>
    tx
      .select({ id: rewardRedemptions.id, name: rewardItems.name, kind: rewardItems.kind, payload: rewardItems.payload, costNgn: rewardRedemptions.costNgn, status: rewardRedemptions.status, note: rewardRedemptions.note, createdAt: rewardRedemptions.createdAt })
      .from(rewardRedemptions)
      .innerJoin(rewardItems, eq(rewardItems.id, rewardRedemptions.itemId))
      .where(eq(rewardRedemptions.userId, userId))
      .orderBy(desc(rewardRedemptions.createdAt))
      .limit(50),
  );
}

/** `key` comes from the form and is unique per press, so a double tap redeems once. */
export async function redeemReward(userId: string, itemId: string, key: string): Promise<{ name: string; status: "fulfilled" | "pending" }> {
  return db.transaction(async (tx) => {
    const [item] = await tx.select().from(rewardItems).where(eq(rewardItems.id, itemId)).for("update");
    if (!item?.active) throw new DomainError("This reward is not available any more.");
    const again = await tx.query.rewardRedemptions.findFirst({ where: eq(rewardRedemptions.idempotencyKey, `${userId}:${key}`) });
    if (again) return { name: item.name, status: again.status === "pending" ? "pending" : "fulfilled" };
    if (item.stock !== null && item.stock < 1) throw new DomainError("This reward has run out.");
    const [{ n }] = await tx.select({ n: count() }).from(rewardRedemptions).where(and(eq(rewardRedemptions.userId, userId), eq(rewardRedemptions.itemId, itemId), ne(rewardRedemptions.status, "refunded")));
    if (n >= item.perUserLimit) throw new DomainError(item.perUserLimit === 1 ? "You already have this reward." : `You can redeem this reward ${item.perUserLimit} times.`);
    const status = item.kind === "opportunity" ? ("pending" as const) : ("fulfilled" as const);
    const [r] = await tx.insert(rewardRedemptions).values({ userId, itemId, costNgn: item.costNgn, status, idempotencyKey: `${userId}:${key}` }).returning();
    await spendCredit(tx, { userId, amountNgn: item.costNgn, type: "reward_redemption", source: "reward", reason: item.name, referenceType: "reward_redemption", referenceId: r.id, idempotencyKey: `reward:${r.id}` });
    if (item.kind === "protection") {
      const added = await addProtection(tx, { userId, count: 1, reason: "reward", idempotencyKey: `reward-token:${r.id}` });
      if (!added) throw new DomainError("You already hold the most protection tokens allowed.");
    }
    if (item.stock !== null) await tx.update(rewardItems).set({ stock: item.stock - 1 }).where(eq(rewardItems.id, item.id));
    await audit({ actorId: userId, action: "reward.redeemed", targetType: "reward_redemption", targetId: r.id, after: { item: item.key, cost: item.costNgn } }, tx);
    return { name: item.name, status };
  });
}

/* ------------------------------------------------------------------ */
/* Staff                                                               */
/* ------------------------------------------------------------------ */

export type RewardItemInput = { id?: string | null; kind: RewardItem["kind"]; name: string; description: string; costNgn: string; game?: string | null; url?: string | null; perUserLimit: number; stock: number | null; active: boolean };

export async function saveRewardItem(actor: AdminActor, d: RewardItemInput) {
  const role = requirePermission(actor, "engagement.manage");
  if (toKobo(d.costNgn) <= 0n) throw new DomainError("Set a cost above zero.");
  if (d.kind === "game" && !d.game) throw new DomainError("Choose which game this unlocks.");
  if (d.kind === "resource" && !/^(https:\/\/|\/)/.test(d.url ?? "")) throw new DomainError("Give the address of the resource, starting with https:// or /.");
  const values = { kind: d.kind, name: d.name.trim(), description: d.description.trim(), costNgn: ngn(d.costNgn), payload: d.kind === "game" ? { game: d.game! } : d.kind === "resource" ? { url: d.url! } : {}, perUserLimit: d.perUserLimit, stock: d.stock, active: d.active, updatedBy: actor.id, updatedAt: new Date() };
  await db.transaction(async (tx) => {
    const before = d.id ? await tx.query.rewardItems.findFirst({ where: eq(rewardItems.id, d.id) }) : null;
    if (d.id && !before) throw new DomainError("Reward not found.");
    const [row] = d.id ? await tx.update(rewardItems).set(values).where(eq(rewardItems.id, d.id)).returning() : await tx.insert(rewardItems).values({ ...values, key: `item_${crypto.randomUUID().slice(0, 8)}` }).returning();
    await audit({ actorId: actor.id, actorRole: role, action: "engagement.reward_item", targetType: "reward_item", targetId: row.id, before: before ?? undefined, after: row }, tx);
  });
}

export async function listRewardItems() {
  return db.select().from(rewardItems).orderBy(desc(rewardItems.active), asc(rewardItems.costNgn));
}

export async function listRedemptions(status?: string) {
  return db
    .select({ r: rewardRedemptions, item: rewardItems.name, kind: rewardItems.kind, name: users.fullName, email: users.email })
    .from(rewardRedemptions)
    .innerJoin(rewardItems, eq(rewardItems.id, rewardRedemptions.itemId))
    .innerJoin(users, eq(users.id, rewardRedemptions.userId))
    .where(status === "pending" ? eq(rewardRedemptions.status, "pending") : undefined)
    .orderBy(sql`${rewardRedemptions.status} = 'pending' desc`, desc(rewardRedemptions.createdAt))
    .limit(100);
}

/** Staff arranged an opportunity, or could not and give the credits back. */
export async function settleRedemption(actor: AdminActor, id: string, outcome: "fulfilled" | "refunded", note: string) {
  const role = requirePermission(actor, "engagement.manage");
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(rewardRedemptions).where(eq(rewardRedemptions.id, id)).for("update");
    if (!r) throw new DomainError("Redemption not found.");
    if (r.userId === actor.id) throw new DomainError("Someone else has to handle your own redemption.");
    if (r.status !== "pending") throw new DomainError("This one is already settled.");
    if (note.trim().length < 5) throw new DomainError("Write a short note the student will see.");
    const item = await tx.query.rewardItems.findFirst({ where: eq(rewardItems.id, r.itemId) });
    await tx.update(rewardRedemptions).set({ status: outcome, note: note.trim(), handledBy: actor.id, updatedAt: new Date() }).where(eq(rewardRedemptions.id, id));
    if (outcome === "refunded") {
      await returnCredit(tx, { userId: r.userId, amountNgn: r.costNgn, source: "reward", reason: `Returned: ${item?.name ?? "reward"}`, referenceType: "reward_redemption", referenceId: r.id, idempotencyKey: `reward-return:${r.id}`, createdBy: actor.id });
      if (item?.stock !== null && item) await tx.update(rewardItems).set({ stock: sql`${rewardItems.stock} + 1` }).where(eq(rewardItems.id, item.id));
    }
    await notify({ userId: r.userId, type: "opportunity.update", title: outcome === "fulfilled" ? `Your reward is ready: ${item?.name}` : `Credits returned: ${item?.name}`, body: note.trim(), href: "/dashboard/credits", dedupeKey: `redemption:${r.id}:${outcome}` }, tx);
    await audit({ actorId: actor.id, actorRole: role, action: `reward.${outcome}`, targetType: "reward_redemption", targetId: id, after: { note: note.trim(), cost: fromKobo(toKobo(r.costNgn)) } }, tx);
  });
}
