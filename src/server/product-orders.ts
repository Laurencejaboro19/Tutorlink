import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { asMember } from "@/db/member";
import { payments, productCategories, productDownloads, productIssues, productOrders, productReviews, products, productVersions, refunds, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { assertFeature } from "@/lib/features";
import { fromKobo, minNgn, percentOf, subNgn, toKobo, type Ngn } from "@/lib/money";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { getSettings } from "@/lib/settings";
import { assertCan } from "./access";
import { requirePermission, type AdminActor } from "./admin";
import { creditBalance, returnCredit, spendCredit } from "./credits";
import { postLedger } from "./ledger";
import { createPaymentIntent } from "./payments";
import { getActivePlan } from "./plans";
import { listFiles } from "./product-files";
import { onSale } from "./products";

/**
 * Buying learning materials.
 *
 *   pending ─(Flutterwave payment verified by the server)─▶ paid ─(refund sent)─▶ refunded
 *           └(not paid within the hour, or failed)──────▶ cancelled
 *
 * The figures are fixed when the order is made: gross, the commission of the seller's current
 * plan (subscription_plans, the same rate as their sessions), what the seller earns and what
 * is payable. Credits are a discount the platform pays for, so a seller always earns on the
 * full price. TutorLink Originals have no seller and no commission: the whole price is
 * platform income (`originals_sale`) and is reported apart from marketplace commission.
 */
export type ProductOrder = typeof productOrders.$inferSelect;
type Payment = typeof payments.$inferSelect;
const CHECKOUT_MINUTES = 60;

const reference = () => `TLM-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;

/** What a buyer would pay, with and without their credits. */
export async function productQuote(userId: string | null, p: { origin: "tutor" | "original"; priceNgn: Ngn }, exec: Tx | typeof db = db) {
  const s = await getSettings(["marketplace.credit_pct", "originals.credit_pct"]);
  const pct = p.origin === "original" ? s["originals.credit_pct"] : s["marketplace.credit_pct"];
  const balance = userId ? await creditBalance(userId, exec as Tx) : "0.00";
  let credit = toKobo(balance) > 0n ? minNgn(balance, percentOf(p.priceNgn, Math.max(0, Math.min(100, pct)))) : "0.00";
  // The card company refuses charges of a few naira, so credits never leave less than ₦100 to pay.
  const left = toKobo(p.priceNgn) - toKobo(credit);
  if (left > 0n && left < 10_000n) credit = toKobo(p.priceNgn) > 10_000n ? fromKobo(toKobo(p.priceNgn) - 10_000n) : "0.00";
  return { credit, due: subNgn(p.priceNgn, credit), balance, pct };
}

export async function buyProduct(userId: string, productId: string, opts: { useCredits: boolean }): Promise<{ order: ProductOrder; payment: Payment | null }> {
  await assertFeature("marketplace");
  await assertCan(userId, "marketplace.buy");
  if (!(await rateLimit(`product:buy:${userId}`, 30, 3600))) throw new DomainError("Please wait a little before buying again.");
  const s = await getSettings(["marketplace.fee_bearer"]);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buy:${userId}:${productId}`}))`);
    const [p] = await tx.select().from(products).where(and(eq(products.id, productId), onSale)).for("share");
    if (!p) throw new DomainError("This is not on sale right now.");
    if (p.sellerId === userId) throw new DomainError("This is your own product.");
    const mine = await tx.select().from(productOrders).where(and(eq(productOrders.buyerId, userId), eq(productOrders.productId, productId), inArray(productOrders.status, ["pending", "paid"])));
    if (mine.some((o) => o.status === "paid")) throw new DomainError("You already have this. It is in My Library.", "owned");
    // A checkout left open a moment ago is replaced, so nobody ends up with two.
    for (const o of mine) await cancelOrder(tx, o, "Started again");

    if (toKobo(p.priceNgn) > 0n) await assertFeature("payments");
    const q = await productQuote(opts.useCredits ? userId : null, p, tx);
    const plan = p.sellerId ? (await getActivePlan(p.sellerId, tx)).plan : null;
    const commission = plan ? percentOf(p.priceNgn, plan.commissionPct) : "0.00";
    const earning = plan ? subNgn(p.priceNgn, commission) : "0.00";
    const [order] = await tx.insert(productOrders).values({
      reference: reference(), productId, origin: p.origin, buyerId: userId, sellerId: p.sellerId, titleAtSale: p.title, versionAtSale: p.liveVersion,
      grossNgn: p.priceNgn, creditNgn: q.credit, amountDueNgn: q.due, planCodeAtSale: plan?.code ?? null, commissionPct: plan?.commissionPct ?? "0.00", commissionNgn: commission, sellerEarningNgn: earning, netPayableNgn: earning,
      feeBearer: (s["marketplace.fee_bearer"] as string) === "seller" && p.sellerId ? "seller" : "platform", expiresAt: new Date(Date.now() + CHECKOUT_MINUTES * 60_000),
    }).returning();
    if (toKobo(q.credit) > 0n) await spendCredit(tx, { userId, amountNgn: q.credit, type: "redemption", source: "product", reason: `Used on ${p.title}`.slice(0, 200), referenceType: "product_order", referenceId: order.id, idempotencyKey: `product:${order.id}:credit` });
    if (toKobo(q.due) === 0n) return { order: await settle(tx, order, null), payment: null };
    const payment = await createPaymentIntent({ userId, purpose: "product", productOrderId: order.id, amountNgn: q.due, title: p.title, description: "Learning material", tx });
    await tx.update(productOrders).set({ paymentId: payment.id }).where(eq(productOrders.id, order.id));
    return { order: { ...order, paymentId: payment.id }, payment };
  });
}

/** Hands over the product and writes the books, in the same transaction as the verified payment. */
async function settle(tx: Tx, o: ProductOrder, payment: Payment | null): Promise<ProductOrder> {
  const { "marketplace.hold_days": hold } = await getSettings(["marketplace.hold_days"]);
  const now = new Date();
  const fee = payment?.providerFeeNgn ?? "0.00";
  const sellerFee = o.feeBearer === "seller" ? minNgn(fee, o.sellerEarningNgn) : "0.00";
  const net = subNgn(o.sellerEarningNgn, sellerFee);
  const [paid] = await tx.update(productOrders).set({ status: "paid", paidAt: now, paymentId: payment?.id ?? null, processingFeeNgn: fee, netPayableNgn: net, payableFrom: o.sellerId ? new Date(now.getTime() + hold * 86_400_000) : null }).where(eq(productOrders.id, o.id)).returning();
  const row = { paymentId: payment?.id ?? null, productOrderId: o.id };
  if (toKobo(o.grossNgn) > 0n) {
    await postLedger(tx, o.sellerId
      ? [
          { ...row, kind: "platform_commission", amountNgn: o.commissionNgn, idempotencyKey: `prod:${o.id}:commission`, memo: `Marketplace commission ${o.commissionPct}% (${o.planCodeAtSale}), ${o.reference}` },
          { ...row, kind: "tutor_earning", amountNgn: net, tutorId: o.sellerId, idempotencyKey: `prod:${o.id}:earning`, memo: `Sale of ${o.titleAtSale}`.slice(0, 300) },
          ...(toKobo(sellerFee) > 0n ? [{ ...row, kind: "processing_fee" as const, amountNgn: sellerFee, idempotencyKey: `prod:${o.id}:fee_from_seller`, memo: "Processing fee carried by the seller" }] : []),
        ]
      : [{ ...row, kind: "originals_sale", amountNgn: o.grossNgn, idempotencyKey: `prod:${o.id}:original`, memo: `TutorLink Original: ${o.titleAtSale}`.slice(0, 300) }]);
  }
  await audit({ actorId: o.buyerId, action: "product.bought", targetType: "product_order", targetId: o.id, after: { productId: o.productId, grossNgn: o.grossNgn, creditNgn: o.creditNgn } }, tx);
  await notify({ userId: o.buyerId, type: "product.bought", title: "It is in your library", body: `${o.titleAtSale} is ready to open.`, href: `/library/${o.id}`, dedupeKey: `product:order:${o.id}:bought` }, tx);
  if (o.sellerId) await notify({ userId: o.sellerId, type: "product.sold", title: "You made a sale", body: `${o.titleAtSale}. You earn ₦${Number(net).toLocaleString("en-NG")}.`, href: "/tutor/marketplace/sales", dedupeKey: `product:order:${o.id}:sold` }, tx);
  return paid;
}

async function cancelOrder(tx: Tx, o: ProductOrder, reason: string) {
  await tx.update(productOrders).set({ status: "cancelled" }).where(eq(productOrders.id, o.id));
  if (o.paymentId) await tx.update(payments).set({ status: "cancelled", failureReason: reason, updatedAt: new Date() }).where(and(eq(payments.id, o.paymentId), eq(payments.status, "initiated")));
  if (toKobo(o.creditNgn) > 0n) await returnCredit(tx, { userId: o.buyerId, amountNgn: o.creditNgn, source: "product", reason: `${reason}: ${o.titleAtSale}`.slice(0, 200), referenceType: "product_order", referenceId: o.id, idempotencyKey: `product:${o.id}:credit_back` });
}

/**
 * Called once the server has verified the money. Returns false when the order can no longer be
 * filled (the checkout had closed and its credits went back, or the buyer already owns it), so
 * the caller queues the money for a refund instead of keeping it.
 */
export async function onProductPaid(tx: Tx, orderId: string, payment: Payment): Promise<boolean> {
  const [o] = await tx.select().from(productOrders).where(eq(productOrders.id, orderId)).for("update");
  if (!o || o.status === "paid" || o.status === "refunded") return o?.paymentId === payment.id;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buy:${o.buyerId}:${o.productId}`}))`);
  const [owned] = await tx.select({ id: productOrders.id }).from(productOrders).where(and(eq(productOrders.buyerId, o.buyerId), eq(productOrders.productId, o.productId), eq(productOrders.status, "paid")));
  const [p] = await tx.select({ status: products.status }).from(products).where(eq(products.id, o.productId));
  if (owned || p.status === "removed" || (o.status === "cancelled" && toKobo(o.creditNgn) > 0n)) return false;
  if (o.status === "cancelled") {
    // The buyer finished paying late, perhaps after opening the checkout again: that newer one is dropped.
    for (const x of await tx.select().from(productOrders).where(and(eq(productOrders.buyerId, o.buyerId), eq(productOrders.productId, o.productId), eq(productOrders.status, "pending")))) await cancelOrder(tx, x, "Paid through an earlier checkout");
  }
  await settle(tx, o, payment);
  return true;
}

export async function onProductPaymentFailed(tx: Tx, orderId: string, payment: Payment) {
  const [o] = await tx.select().from(productOrders).where(eq(productOrders.id, orderId)).for("update");
  if (!o || o.status !== "pending") return;
  await cancelOrder(tx, o, "Payment not completed");
  await notify({ userId: o.buyerId, type: "product.payment_failed", title: "Payment not completed", body: `${o.titleAtSale} was not bought. ${toKobo(o.creditNgn) > 0n ? "Your credits are back. " : ""}You can try again.`, href: `/materials/${o.productId}`, dedupeKey: `product:order:${o.id}:failed:${payment.id}` }, tx);
}

/** Every 15 minutes: checkouts nobody finished. */
export async function expireProductOrders(now = new Date()): Promise<number> {
  const stale = await db.select({ id: productOrders.id }).from(productOrders).where(and(eq(productOrders.status, "pending"), lt(productOrders.expiresAt, now))).limit(200);
  for (const { id } of stale) {
    await db.transaction(async (tx) => {
      const [o] = await tx.select().from(productOrders).where(eq(productOrders.id, id)).for("update");
      if (o.status === "pending") await cancelOrder(tx, o, "Checkout expired");
    });
  }
  return stale.length;
}

/* ------------------------------------------------------------------ */
/* Refunds and problems                                                */
/* ------------------------------------------------------------------ */

/** The money has gone back: close access, reverse both shares and return the credits. */
export async function onProductRefunded(tx: Tx, orderId: string, actorId: string | null) {
  const [o] = await tx.select().from(productOrders).where(eq(productOrders.id, orderId)).for("update");
  if (!o || o.status !== "paid") return;
  await tx.update(productOrders).set({ status: "refunded", refundedAt: new Date() }).where(eq(productOrders.id, o.id));
  const row = { paymentId: o.paymentId, productOrderId: o.id, createdBy: actorId };
  if (toKobo(o.grossNgn) > 0n) {
    await postLedger(tx, o.sellerId
      ? [
          { ...row, kind: "platform_commission", amountNgn: `-${o.commissionNgn}`, idempotencyKey: `prod:${o.id}:refund:commission`, memo: `Commission reversed, ${o.reference}` },
          { ...row, kind: "refund", amountNgn: `-${o.netPayableNgn}`, tutorId: o.sellerId, idempotencyKey: `prod:${o.id}:refund:earning`, memo: `Refunded sale of ${o.titleAtSale}`.slice(0, 300) },
        ]
      : [{ ...row, kind: "originals_sale", amountNgn: `-${o.grossNgn}`, idempotencyKey: `prod:${o.id}:refund:original`, memo: `Refunded: ${o.titleAtSale}`.slice(0, 300) }]);
  }
  if (toKobo(o.creditNgn) > 0n) await returnCredit(tx, { userId: o.buyerId, amountNgn: o.creditNgn, source: "product", reason: `Refund: ${o.titleAtSale}`.slice(0, 200), referenceType: "product_order", referenceId: o.id, idempotencyKey: `product:${o.id}:credit_back`, createdBy: actorId });
  await tx.update(productIssues).set({ status: "refunded", closedAt: new Date() }).where(and(eq(productIssues.orderId, o.id), inArray(productIssues.status, ["open", "refunding"])));
  if (o.sellerId) await notify({ userId: o.sellerId, type: "product.refunded", title: "A sale was refunded", body: `${o.titleAtSale}. ₦${Number(o.netPayableNgn).toLocaleString("en-NG")} was taken back from your earnings.`, href: "/tutor/marketplace/sales", dedupeKey: `product:order:${o.id}:refund:seller` }, tx);
  await notify({ userId: o.buyerId, type: "product.refunded", title: "Your purchase was refunded", body: `${o.titleAtSale} has left your library.`, href: "/library", dedupeKey: `product:order:${o.id}:refund:buyer` }, tx);
}

export const ISSUE_KINDS = { not_as_described: "Not what was described", cannot_open: "I cannot open it", wrong_file: "Wrong or missing file", poor_quality: "Hard to read or full of mistakes", other: "Something else" } as const;
export type IssueKind = keyof typeof ISSUE_KINDS;

export async function openIssue(userId: string, orderId: string, kind: IssueKind, message: string) {
  if (!(kind in ISSUE_KINDS)) throw new DomainError("Choose what is wrong.");
  if (message.trim().length < 15) throw new DomainError("Tell us in a sentence or two what is wrong.");
  const { "marketplace.refund_days": days } = await getSettings(["marketplace.refund_days"]);
  await db.transaction(async (tx) => {
    const [o] = await tx.select().from(productOrders).where(and(eq(productOrders.id, orderId), eq(productOrders.buyerId, userId))).for("update");
    if (!o || o.status !== "paid") throw new DomainError("Purchase not found.");
    if (o.paidAt!.getTime() < Date.now() - days * 86_400_000) throw new DomainError(`Problems can be reported within ${days} days of buying. You can still write to support.`);
    const [row] = await tx.insert(productIssues).values({ orderId, openedBy: userId, kind, message: message.trim().slice(0, 2000) }).onConflictDoNothing().returning();
    if (!row) throw new DomainError("You have already reported this. We are looking at it.");
    // The seller cannot withdraw this sale while it is in question.
    if (o.sellerId) {
      await tx.update(productOrders).set({ payableFrom: new Date(Math.max(o.payableFrom?.getTime() ?? 0, Date.now() + 30 * 86_400_000)) }).where(eq(productOrders.id, o.id));
      await notify({ userId: o.sellerId, type: "product.issue", title: "A buyer reported a problem", body: `${o.titleAtSale}: ${ISSUE_KINDS[kind].toLowerCase()}. Our team will look at it. This sale stays on hold until then.`, href: "/tutor/marketplace/sales", dedupeKey: `product:issue:${row.id}` }, tx);
    }
    await audit({ actorId: userId, action: "product.issue_opened", targetType: "product_order", targetId: orderId, after: { kind } }, tx);
  });
}

export async function settleIssue(actor: AdminActor, issueId: string, refund: boolean, note: string) {
  const role = requirePermission(actor, "marketplace.manage");
  if (note.trim().length < 5) throw new DomainError("Write a note. The buyer sees it.");
  return db.transaction(async (tx) => {
    const [i] = await tx.select().from(productIssues).where(eq(productIssues.id, issueId)).for("update");
    if (!i || i.status !== "open") throw new DomainError("This problem is already settled.");
    const [o] = await tx.select().from(productOrders).where(eq(productOrders.id, i.orderId)).for("update");
    const done = { note: note.trim().slice(0, 1000), handledBy: actor.id };
    if (refund) await refundOrder(tx, o, actor, note, i.id, done);
    else {
      await tx.update(productIssues).set({ ...done, status: "declined", closedAt: new Date() }).where(eq(productIssues.id, i.id));
      if (o.sellerId) await tx.update(productOrders).set({ payableFrom: new Date() }).where(eq(productOrders.id, o.id));
      await notify({ userId: i.openedBy, type: "product.issue", title: "About the problem you reported", body: note.trim().slice(0, 400), href: `/library/${o.id}`, dedupeKey: `product:issue:${i.id}:declined` }, tx);
    }
    await audit({ actorId: actor.id, actorRole: role, action: refund ? "product.issue_refund" : "product.issue_declined", targetType: "product_order", targetId: o.id, after: { note } }, tx);
  });
}

/** Card payments go through the normal finance approval; orders paid only with credits, or free, close at once. */
async function refundOrder(tx: Tx, o: ProductOrder, actor: AdminActor, reason: string, issueId: string | null, done: { note: string; handledBy: string }) {
  if (o.status !== "paid") throw new DomainError("Only a paid order can be refunded.");
  if (o.paymentId && toKobo(o.amountDueNgn) > 0n) {
    const [open] = await tx.select({ id: refunds.id }).from(refunds).where(and(eq(refunds.productOrderId, o.id), inArray(refunds.status, ["requested", "approved", "processing", "completed", "failed"])));
    if (open) throw new DomainError("A refund for this order is already with finance.");
    const [r] = await tx.insert(refunds).values({ paymentId: o.paymentId, productOrderId: o.id, requestedBy: o.buyerId, amountNgn: o.amountDueNgn, reason: reason.trim().slice(0, 500), status: "requested" }).returning();
    if (issueId) await tx.update(productIssues).set({ ...done, status: "refunding", refundId: r.id }).where(eq(productIssues.id, issueId));
  } else {
    if (issueId) await tx.update(productIssues).set(done).where(eq(productIssues.id, issueId));
    await onProductRefunded(tx, o.id, actor.id);
  }
}
/** Staff can also refund without a report from the buyer, for example after a copyright removal. */
export async function staffRefund(actor: AdminActor, orderId: string, note: string) {
  const role = requirePermission(actor, "marketplace.manage");
  if (note.trim().length < 5) throw new DomainError("Give the reason.");
  await db.transaction(async (tx) => {
    const [o] = await tx.select().from(productOrders).where(eq(productOrders.id, orderId)).for("update");
    if (!o) throw new DomainError("Order not found.");
    const [i] = await tx.select({ id: productIssues.id }).from(productIssues).where(and(eq(productIssues.orderId, orderId), eq(productIssues.status, "open")));
    await refundOrder(tx, o, actor, note, i?.id ?? null, { note: note.trim().slice(0, 1000), handledBy: actor.id });
    await audit({ actorId: actor.id, actorRole: role, action: "product.refund", targetType: "product_order", targetId: orderId, after: { note } }, tx);
  });
}
/** Finance refused the refund: the report closes and the sale can be withdrawn again. */
export async function onProductRefundRejected(tx: Tx, orderId: string, note: string) {
  await tx.update(productIssues).set({ status: "declined", note, closedAt: new Date() }).where(and(eq(productIssues.orderId, orderId), eq(productIssues.status, "refunding")));
  await tx.update(productOrders).set({ payableFrom: new Date() }).where(and(eq(productOrders.id, orderId), eq(productOrders.status, "paid"), sql`${productOrders.sellerId} is not null`));
}

/* ------------------------------------------------------------------ */
/* My Library and reviews                                              */
/* ------------------------------------------------------------------ */

/** Read under row level security, so it can only ever return this person's own purchases. */
export async function listLibrary(userId: string) {
  return asMember(userId, async (tx) => {
    const orders = await tx.select().from(productOrders).where(and(eq(productOrders.buyerId, userId), eq(productOrders.status, "paid"))).orderBy(desc(productOrders.paidAt)).limit(200);
    return orders;
  }).then(async (orders) => {
    const info = orders.length ? await db.select({ id: products.id, title: products.title, coverAssetId: products.coverAssetId, liveVersion: products.liveVersion, status: products.status, length: products.length, category: productCategories.name }).from(products).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).where(inArray(products.id, orders.map((o) => o.productId))) : [];
    const by = new Map(info.map((p) => [p.id, p]));
    return orders.map((o) => ({ o, p: by.get(o.productId)! }));
  });
}

export async function libraryItem(userId: string, orderId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null;
  const [o] = await db.select().from(productOrders).where(and(eq(productOrders.id, orderId), eq(productOrders.buyerId, userId), inArray(productOrders.status, ["paid", "refunded"])));
  if (!o) return null;
  const [p] = await db.select({ p: products, seller: users.displayName, category: productCategories.name }).from(products).leftJoin(users, eq(users.id, products.sellerId)).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).where(eq(products.id, o.productId));
  const [files, versions, [review], [issue]] = await Promise.all([
    o.status === "paid" && p.p.status !== "removed" ? listFiles(o.productId, p.p.liveVersion, ["main"]) : [],
    db.select().from(productVersions).where(and(eq(productVersions.productId, o.productId), sql`${productVersions.version} > ${o.versionAtSale}`)).orderBy(desc(productVersions.version)),
    db.select().from(productReviews).where(eq(productReviews.orderId, o.id)),
    db.select().from(productIssues).where(eq(productIssues.orderId, o.id)).orderBy(desc(productIssues.createdAt)).limit(1),
  ]);
  return { o, ...p, files, versions, review: review ?? null, issue: issue ?? null };
}

export async function reviewProduct(userId: string, orderId: string, stars: number, comment: string) {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new DomainError("Choose from 1 to 5 stars.");
  const [o] = await db.select().from(productOrders).where(and(eq(productOrders.id, orderId), eq(productOrders.buyerId, userId), eq(productOrders.status, "paid")));
  if (!o) throw new DomainError("Only buyers can review a product.");
  const set = { rating: stars, comment: comment.trim().slice(0, 1500), updatedAt: new Date() };
  const [row] = await db.insert(productReviews).values({ productId: o.productId, orderId, buyerId: userId, ...set }).onConflictDoUpdate({ target: productReviews.orderId, set }).returning();
  if (o.sellerId && row.createdAt.getTime() === row.updatedAt.getTime()) await notify({ userId: o.sellerId, type: "review.new", title: `New ${stars}-star review`, body: o.titleAtSale, href: `/tutor/marketplace/${o.productId}`, dedupeKey: `product:review:${row.id}` });
}
export async function moderateReview(actor: AdminActor, id: string, hide: boolean) {
  const role = requirePermission(actor, "marketplace.manage");
  await db.update(productReviews).set({ status: hide ? "hidden" : "published" }).where(eq(productReviews.id, id));
  await audit({ actorId: actor.id, actorRole: role, action: hide ? "product_review.hide" : "product_review.show", targetType: "product_review", targetId: id });
}

/* ------------------------------------------------------------------ */
/* Seller figures                                                      */
/* ------------------------------------------------------------------ */

/** Earnings from products that cannot be withdrawn yet. The payout page takes this off the balance. */
export async function heldProductEarnings(tutorId: string, exec: Tx | typeof db = db): Promise<Ngn> {
  const [r] = await exec.select({ n: sql<string>`coalesce(sum(${productOrders.netPayableNgn}), 0)::text` }).from(productOrders).where(and(eq(productOrders.sellerId, tutorId), eq(productOrders.status, "paid"), sql`${productOrders.payableFrom} > now()`));
  return fromKobo(toKobo(r.n));
}

export async function sellerDashboard(userId: string) {
  const [[p], [o], best] = await Promise.all([
    db.select({ total: count(), published: sql<number>`count(*) filter (where ${products.status} = 'published')::int`, pending: sql<number>`count(*) filter (where ${products.status} = 'submitted' or ${products.revisionStatus} = 'submitted')::int` }).from(products).where(and(eq(products.sellerId, userId), sql`${products.status} not in ('archived', 'removed')`)),
    db.select({ sales: sql<number>`count(*) filter (where ${productOrders.status} = 'paid')::int`, gross: sum("gross_ngn"), commission: sum("commission_ngn"), fees: sql<string>`coalesce(sum(${productOrders.sellerEarningNgn} - ${productOrders.netPayableNgn}) filter (where ${productOrders.status} = 'paid'), 0)::text`, earned: sum("net_payable_ngn"), held: sql<string>`coalesce(sum(${productOrders.netPayableNgn}) filter (where ${productOrders.status} = 'paid' and ${productOrders.payableFrom} > now()), 0)::text`, refunded: sql<number>`count(*) filter (where ${productOrders.status} = 'refunded')::int` }).from(productOrders).where(eq(productOrders.sellerId, userId)),
    db.select({ month: sql<string>`to_char(${productOrders.paidAt} at time zone 'Africa/Lagos', 'YYYY-MM')`, sales: count(), earned: sql<string>`sum(${productOrders.netPayableNgn})::text` }).from(productOrders).where(and(eq(productOrders.sellerId, userId), eq(productOrders.status, "paid"), gte(productOrders.paidAt, new Date(Date.now() - 365 * 86_400_000)))).groupBy(sql`1`).orderBy(asc(sql`1`)),
  ]);
  return { ...p, ...o, months: best };
}
function sum(col: "gross_ngn" | "commission_ngn" | "net_payable_ngn") {
  return sql<string>`coalesce(sum("product_orders".${sql.identifier(col)}) filter (where "product_orders"."status" = 'paid'), 0)::text`;
}

export async function sellerSales(userId: string, page = 1, size = 25) {
  const where = and(eq(productOrders.sellerId, userId), inArray(productOrders.status, ["paid", "refunded"]));
  const [rows, [{ n }]] = await Promise.all([
    db.select({ o: productOrders, buyer: users.displayName, issue: sql<string | null>`(select i.status from product_issues i where i.order_id = "product_orders"."id" order by i.created_at desc limit 1)` }).from(productOrders).innerJoin(users, eq(users.id, productOrders.buyerId)).where(where).orderBy(desc(productOrders.paidAt)).limit(size).offset((page - 1) * size),
    db.select({ n: count() }).from(productOrders).where(where),
  ]);
  return { rows, total: n, pageCount: Math.max(1, Math.ceil(n / size)) };
}

/* ------------------------------------------------------------------ */
/* Staff lists and reports                                             */
/* ------------------------------------------------------------------ */

export const listIssues = (open: boolean) =>
  db.select({ i: productIssues, o: productOrders, buyer: users.fullName, email: users.email, opened: sql<number>`(select count(*)::int from product_downloads d where d.order_id = "product_orders"."id")` }).from(productIssues).innerJoin(productOrders, eq(productOrders.id, productIssues.orderId)).innerJoin(users, eq(users.id, productIssues.openedBy)).where(open ? inArray(productIssues.status, ["open", "refunding"]) : inArray(productIssues.status, ["refunded", "declined"])).orderBy(desc(productIssues.createdAt)).limit(100);

export async function adminOrders(f: { q?: string; status?: string; origin?: string; page?: number }, size = 25) {
  const page = Math.max(1, f.page ?? 1);
  const where = and(f.status ? sql`${productOrders.status}::text = ${f.status}` : undefined, f.origin ? eq(productOrders.origin, f.origin as "tutor") : undefined, f.q ? or(ilike(productOrders.reference, `%${f.q}%`), ilike(productOrders.titleAtSale, `%${f.q}%`), ilike(users.email, `%${f.q}%`), ilike(users.fullName, `%${f.q}%`)) : undefined);
  const [rows, [{ n }]] = await Promise.all([
    db.select({ o: productOrders, buyer: users.fullName, seller: sql<string | null>`(select s.full_name from users s where s.id = "product_orders"."seller_id")` }).from(productOrders).innerJoin(users, eq(users.id, productOrders.buyerId)).where(where).orderBy(desc(productOrders.createdAt)).limit(size).offset((page - 1) * size),
    db.select({ n: count() }).from(productOrders).innerJoin(users, eq(users.id, productOrders.buyerId)).where(where),
  ]);
  return { rows, total: n, page, pageCount: Math.max(1, Math.ceil(n / size)) };
}

export type SalesReport = { sales: number; gross: string; commission: string; sellerEarnings: string; credits: string; fees: string; feesFromSellers: string; refundedCount: number; refunded: string; net: string };
/**
 * Money for one side of the shop over a period, by the day of sale. Marketplace: the platform's
 * income is the commission. Originals: it is the whole price. Net takes off the processing fees
 * the platform carried and the credits it paid for. Refunded sales are counted apart, and the
 * fee on them is still a cost, because Flutterwave does not return it.
 */
export async function salesReport(origin: "tutor" | "original", from: Date, to: Date): Promise<SalesReport> {
  const { rows } = await db.execute<Record<string, string | number>>(sql`select
      count(*) filter (where status = 'paid')::int as sales, coalesce(sum(gross_ngn) filter (where status = 'paid'), 0)::text as gross, coalesce(sum(commission_ngn) filter (where status = 'paid'), 0)::text as commission,
      coalesce(sum(net_payable_ngn) filter (where status = 'paid'), 0)::text as "sellerEarnings", coalesce(sum(credit_ngn) filter (where status = 'paid'), 0)::text as credits,
      coalesce(sum(processing_fee_ngn), 0)::text as fees, coalesce(sum(seller_earning_ngn - net_payable_ngn) filter (where status = 'paid'), 0)::text as "feesFromSellers",
      count(*) filter (where status = 'refunded')::int as "refundedCount", coalesce(sum(gross_ngn) filter (where status = 'refunded'), 0)::text as refunded
    from product_orders where origin = ${origin} and status in ('paid', 'refunded') and paid_at >= ${from} and paid_at < ${to}`);
  const r = rows[0] as unknown as Omit<SalesReport, "net">;
  const income = toKobo(origin === "tutor" ? r.commission : r.gross);
  return { ...r, net: fromKobo(income - toKobo(r.fees) + toKobo(r.feesFromSellers) - toKobo(r.credits)) };
}

export async function topSellers(from: Date, to: Date) {
  return db.select({ id: users.id, name: users.fullName, sales: count(), gross: sql<string>`sum(${productOrders.grossNgn})::text`, commission: sql<string>`sum(${productOrders.commissionNgn})::text`, earned: sql<string>`sum(${productOrders.netPayableNgn})::text`,
      products: sql<number>`(select count(*)::int from products p where p.seller_id = "users"."id" and p.status = 'published')`, rating: sql<string | null>`(select avg(r.rating)::numeric(3,2) from product_reviews r join products p on p.id = r.product_id where p.seller_id = "users"."id" and r.status = 'published')`,
      refunded: sql<number>`(select count(*)::int from product_orders x where x.seller_id = "users"."id" and x.status = 'refunded')`, open: sql<number>`(select count(*)::int from product_issues i join product_orders x on x.id = i.order_id where x.seller_id = "users"."id" and i.status = 'open')` })
    .from(productOrders).innerJoin(users, eq(users.id, productOrders.sellerId)).where(and(eq(productOrders.status, "paid"), gte(productOrders.paidAt, from), lt(productOrders.paidAt, to))).groupBy(users.id).orderBy(desc(sql`sum(${productOrders.grossNgn})`)).limit(50);
}
export async function bestSellers(origin: "tutor" | "original", from: Date, to: Date) {
  return db.select({ id: products.id, title: products.title, sales: count(), gross: sql<string>`sum(${productOrders.grossNgn})::text`, rating: sql<string | null>`(select avg(r.rating)::numeric(3,2) from product_reviews r where r.product_id = "products"."id" and r.status = 'published')` })
    .from(productOrders).innerJoin(products, eq(products.id, productOrders.productId)).where(and(eq(productOrders.origin, origin), eq(productOrders.status, "paid"), gte(productOrders.paidAt, from), lt(productOrders.paidAt, to))).groupBy(products.id).orderBy(desc(count())).limit(20);
}
export async function salesBySubject(origin: "tutor" | "original", from: Date, to: Date) {
  return (await db.execute<{ subject: string; sales: number; gross: string }>(sql`select coalesce(s.name, 'Other') as subject, count(*)::int as sales, sum(o.gross_ngn)::text as gross from product_orders o join products p on p.id = o.product_id left join subjects s on s.id = p.subject_id where o.origin = ${origin} and o.status = 'paid' and o.paid_at >= ${from} and o.paid_at < ${to} group by 1 order by 2 desc limit 20`)).rows;
}
export const exportOrders = (origin: "tutor" | "original", from: Date, to: Date) =>
  db.select({ o: productOrders, payment: payments.reference }).from(productOrders).leftJoin(payments, eq(payments.id, productOrders.paymentId)).where(and(eq(productOrders.origin, origin), inArray(productOrders.status, ["paid", "refunded"]), gte(productOrders.paidAt, from), lt(productOrders.paidAt, to))).orderBy(asc(productOrders.paidAt)).limit(20_000);

export const lastDownloads = (orderId: string) => db.select().from(productDownloads).where(eq(productDownloads.orderId, orderId)).orderBy(desc(productDownloads.at)).limit(20);
export const reviewsForStaff = (productId: string) =>
  db.select({ id: productReviews.id, rating: productReviews.rating, comment: productReviews.comment, status: productReviews.status, by: users.fullName }).from(productReviews).innerJoin(users, eq(users.id, productReviews.buyerId)).where(eq(productReviews.productId, productId)).orderBy(desc(productReviews.createdAt)).limit(100);
