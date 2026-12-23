import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { productDeliveries, productIssues, productOrders, products, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { compareNgn, ngn } from "@/lib/money";
import { notify } from "@/lib/notify";
import { DomainError } from "@/lib/result";
import { getSettings } from "@/lib/settings";
import { phoneSchema } from "@/lib/validation";
import { requirePermission, type AdminActor } from "./admin";
import type { Product } from "./products";

/**
 * Printed goods, sent by the seller (or by our own team for TutorLink Originals).
 *
 *   waiting ─(paid)─▶ to_send ─(seller sends it)─▶ sent ─(buyer has it, or enough days pass)─▶ arrived
 *      └(not paid)──────┴(refunded before sending)──▶ cancelled
 *
 * Copies are set aside when the order is made and go back if it is not paid or not sent. The
 * seller's share is held until the order arrives, plus the usual hold days. The address is shown
 * to the seller only while there is something to send, and is erased 90 days after the end.
 */
export type Delivery = typeof productDeliveries.$inferSelect;
export type Address = { name: string; phone: string; address: string; state: string; note: string };
type Order = typeof productOrders.$inferSelect;
const DAY = 86_400_000;
export const DELIVERY_LABEL = { waiting: "Not paid", to_send: "To send", sent: "On its way", arrived: "Arrived", cancelled: "Cancelled" } as const;
export const MAX_COPIES = 10;

export function cleanAddress(a: Address): Address {
  const t = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
  const d = { name: t(a.name, 120), phone: a.phone.replace(/[\s-]/g, ""), address: t(a.address, 300), state: t(a.state, 60), note: t(a.note, 200) };
  if (d.name.length < 3) throw new DomainError("Enter the name of the person who will receive it.");
  if (!phoneSchema.safeParse(d.phone).success) throw new DomainError("Enter a Nigerian phone number the courier can call.");
  if (d.address.length < 10) throw new DomainError("Enter the full address: number, street and town.");
  if (!d.state) throw new DomainError("Choose the state.");
  return d;
}

/** Set copies aside. False when there are not enough. */
export async function takeStock(tx: Tx, productId: string, n: number): Promise<boolean> {
  const rows = await tx.update(products).set({ stock: sql`${products.stock} - ${n}` }).where(and(eq(products.id, productId), sql`${products.stock} >= ${n}`)).returning({ stock: products.stock, sellerId: products.sellerId, title: products.title });
  if (!rows.length) return false;
  if (rows[0].stock === 0 && rows[0].sellerId) await notify({ userId: rows[0].sellerId, type: "product.delivery", title: "You are out of copies", body: `${rows[0].title} shows as sold out. Add copies when you have more.`, href: `/tutor/marketplace/${productId}`, dedupeKey: `product:${productId}:out:${new Date().toISOString().slice(0, 10)}` }, tx);
  return true;
}
const returnStock = (tx: Tx, o: Order) => tx.update(products).set({ stock: sql`coalesce(${products.stock}, 0) + ${o.quantity}` }).where(eq(products.id, o.productId));

export async function onOrderPaid(tx: Tx, o: Order) {
  await tx.update(productDeliveries).set({ status: "to_send", createdAt: new Date() }).where(eq(productDeliveries.orderId, o.id));
}
/** Not paid, or refunded. Copies go back on the shelf only if they never left. */
export async function onOrderClosed(tx: Tx, o: Order) {
  const [d] = await tx.update(productDeliveries).set({ status: "cancelled" }).where(and(eq(productDeliveries.orderId, o.id), inArray(productDeliveries.status, ["waiting", "to_send"]))).returning({ id: productDeliveries.orderId });
  if (d) await returnStock(tx, o);
}

/** Copies in hand, what sending costs and how it is sent. Works at once, like the price. */
export async function saveDeliveryTerms(tx: Tx, p: Product, d: { stock: number; was: number | null; deliveryFeeNgn: string; deliveryNote: string }) {
  if (p.delivery !== "physical") throw new DomainError("This material is a download, so there is nothing to send.");
  if (!Number.isInteger(d.stock) || d.stock < 0 || d.stock > 100_000) throw new DomainError("Enter how many copies you have, from 0 to 100,000.");
  const [now] = await tx.select({ stock: products.stock }).from(products).where(eq(products.id, p.id)).for("update");
  if (now.stock !== d.was && d.stock !== now.stock) throw new DomainError(`A copy was sold or returned while this page was open. You now have ${now.stock ?? 0}. Check the number and save again.`);
  let fee: string;
  try {
    fee = ngn(d.deliveryFeeNgn || "0");
  } catch {
    throw new DomainError("Enter the delivery cost in naira, or 0.");
  }
  if (compareNgn(fee, "0") < 0 || compareNgn(fee, "20000") > 0) throw new DomainError("Delivery can cost up to ₦20,000.");
  const note = d.deliveryNote.replace(/\s+/g, " ").trim().slice(0, 200);
  if (/https?:|www\.|@|\+?\d[\d\s-]{8,}/i.test(note)) throw new DomainError("Leave out links, emails and phone numbers. Buyers can write to you on TutorLink-NG.");
  await tx.update(products).set({ stock: d.stock, deliveryFeeNgn: fee, deliveryNote: note, updatedAt: new Date() }).where(eq(products.id, p.id));
}

/* ---- Sending and receiving ---- */

/** The seller's own order, or a TutorLink Original for staff who run the shop. */
async function orderToSend(tx: Tx, actor: AdminActor, orderId: string) {
  const [o] = /^[0-9a-f-]{36}$/i.test(orderId) ? await tx.select().from(productOrders).where(eq(productOrders.id, orderId)).for("update") : [];
  if (!o || o.delivery !== "physical") throw new DomainError("Order not found.");
  if (o.sellerId !== actor.id) {
    if (o.origin !== "original") throw new DomainError("Order not found.");
    requirePermission(actor, "marketplace.manage");
  }
  const [d] = await tx.select().from(productDeliveries).where(eq(productDeliveries.orderId, orderId)).for("update");
  return { o, d };
}

export async function markSent(actor: AdminActor, orderId: string, courier: string) {
  const how = courier.replace(/\s+/g, " ").trim().slice(0, 200);
  if (how.length < 3) throw new DomainError("Say how you sent it, for example GIG Logistics and the tracking number.");
  const { "marketplace.arrive_days": days } = await getSettings(["marketplace.arrive_days"]);
  await db.transaction(async (tx) => {
    const { o, d } = await orderToSend(tx, actor, orderId);
    if (o.status !== "paid" || !["to_send", "sent"].includes(d.status)) throw new DomainError("There is nothing to send on this order.");
    const first = d.status === "to_send";
    if (first) {
      const [r] = await tx.select({ s: productIssues.status }).from(productIssues).where(and(eq(productIssues.orderId, orderId), eq(productIssues.status, "refunding")));
      if (r) throw new DomainError("This order is being refunded. Do not send it.");
    }
    await tx.update(productDeliveries).set({ courier: how, ...(first ? { status: "sent" as const, sentAt: new Date() } : {}) }).where(eq(productDeliveries.orderId, orderId));
    await audit({ actorId: actor.id, action: first ? "product.sent" : "product.sent_details", targetType: "product_order", targetId: orderId, after: { courier: how } }, tx);
    if (first) await notify({ userId: o.buyerId, type: "product.delivery", title: "Your order is on its way", body: `${o.titleAtSale}, sent with ${how}. Tell us when it arrives. If we hear nothing in ${days} days, we count it as arrived.`, href: `/library/${o.id}`, dedupeKey: `product:order:${o.id}:sent` }, tx);
  });
}

async function arrived(tx: Tx, o: Order, how: "buyer" | "time" | "staff", now = new Date()) {
  const { "marketplace.hold_days": hold } = await getSettings(["marketplace.hold_days"]);
  await tx.update(productDeliveries).set({ status: "arrived", arrivedAt: now, arrivedHow: how }).where(eq(productDeliveries.orderId, o.id));
  if (!o.sellerId) return;
  const [open] = await tx.select({ id: productIssues.id }).from(productIssues).where(and(eq(productIssues.orderId, o.id), inArray(productIssues.status, ["open", "refunding"])));
  const from = new Date(now.getTime() + hold * DAY);
  // While a problem is open the sale stays on hold; settling it decides what happens next.
  if (!open && o.payableFrom && o.payableFrom > from) await tx.update(productOrders).set({ payableFrom: from }).where(eq(productOrders.id, o.id));
  await notify({ userId: o.sellerId, type: "product.delivery", title: "Your order arrived", body: `${o.titleAtSale}, ${o.reference}. ${open ? "The buyer reported a problem, so our team looks at it first." : `You can withdraw what it earned in ${hold} days.`}`, href: "/tutor/marketplace/sales", dedupeKey: `product:order:${o.id}:arrived` }, tx);
}

export async function markArrived(buyerId: string, orderId: string) {
  await db.transaction(async (tx) => {
    const [o] = /^[0-9a-f-]{36}$/i.test(orderId) ? await tx.select().from(productOrders).where(and(eq(productOrders.id, orderId), eq(productOrders.buyerId, buyerId))).for("update") : [];
    const [d] = o ? await tx.select().from(productDeliveries).where(eq(productDeliveries.orderId, orderId)).for("update") : [];
    if (!d || o.status !== "paid") throw new DomainError("Order not found.");
    if (d.status === "arrived") return;
    if (d.status !== "sent" && d.status !== "to_send") throw new DomainError("Order not found.");
    await arrived(tx, o, "buyer");
    await audit({ actorId: buyerId, action: "product.arrived", targetType: "product_order", targetId: orderId }, tx);
  });
}

/** Every 15 minutes: orders the buyer never answered about, and orders the seller has not sent. */
export async function deliveryRound(now = new Date()): Promise<{ arrived: number; late: number }> {
  const s = await getSettings(["marketplace.arrive_days", "marketplace.send_days"]);
  const old = await db.select({ id: productDeliveries.orderId }).from(productDeliveries).innerJoin(productOrders, eq(productOrders.id, productDeliveries.orderId))
    .where(and(eq(productDeliveries.status, "sent"), eq(productOrders.status, "paid"), lt(productDeliveries.sentAt, new Date(now.getTime() - s["marketplace.arrive_days"] * DAY)), sql`not exists (select 1 from product_issues i where i.order_id = "product_deliveries"."order_id" and i.status in ('open', 'refunding'))`)).limit(100);
  for (const { id } of old)
    await db.transaction(async (tx) => {
      const [o] = await tx.select().from(productOrders).where(eq(productOrders.id, id)).for("update");
      const [d] = await tx.select().from(productDeliveries).where(eq(productDeliveries.orderId, id)).for("update");
      if (d.status !== "sent" || o.status !== "paid") return;
      await arrived(tx, o, "time", now);
      await notify({ userId: o.buyerId, type: "product.delivery", title: "We counted your order as arrived", body: `${o.titleAtSale}. If it did not come, report the problem now.`, href: `/library/${o.id}`, dedupeKey: `product:order:${o.id}:counted` }, tx);
    });
  const late = await db.update(productDeliveries).set({ lateToldAt: now }).where(and(eq(productDeliveries.status, "to_send"), isNull(productDeliveries.lateToldAt), lt(productDeliveries.createdAt, new Date(now.getTime() - s["marketplace.send_days"] * DAY)))).returning({ id: productDeliveries.orderId });
  for (const { id } of late) {
    const [o] = await db.select().from(productOrders).where(eq(productOrders.id, id));
    await notify({ userId: o.buyerId, type: "product.delivery", title: "Your order has not been sent yet", body: `${o.titleAtSale}. You can wait, or report it and ask for your money back.`, href: `/library/${o.id}`, dedupeKey: `product:order:${o.id}:late:buyer` });
    if (o.sellerId) await notify({ userId: o.sellerId, type: "product.delivery", title: "An order is late", body: `${o.titleAtSale}, ${o.reference}. Send it today, or the buyer can ask for a refund.`, href: "/tutor/marketplace/sales", dedupeKey: `product:order:${o.id}:late:seller` });
  }
  return { arrived: old.length, late: late.length };
}

/** Daily: addresses are personal, so they are erased once nobody needs them. */
export async function eraseOldAddresses(now = new Date()): Promise<number> {
  const rows = await db.update(productDeliveries).set({ name: "Erased", phone: "", address: "Erased", note: "", erasedAt: now })
    .where(and(isNull(productDeliveries.erasedAt), or(and(eq(productDeliveries.status, "arrived"), lt(productDeliveries.arrivedAt, new Date(now.getTime() - 90 * DAY))), and(eq(productDeliveries.status, "cancelled"), lt(productDeliveries.createdAt, new Date(now.getTime() - 14 * DAY)))))).returning({ id: productDeliveries.orderId });
  return rows.length;
}

/* ---- Lists ---- */

/** What still has to go out: a seller's own orders, or the Originals for staff. */
export const listToSend = (sellerId: string | null) =>
  db.select({ o: productOrders, d: productDeliveries, issue: sql<string | null>`(select i.status from product_issues i where i.order_id = "product_orders"."id" and i.status in ('open', 'refunding') limit 1)` }).from(productDeliveries).innerJoin(productOrders, eq(productOrders.id, productDeliveries.orderId))
    .where(and(sellerId ? eq(productOrders.sellerId, sellerId) : eq(productOrders.origin, "original"), eq(productOrders.status, "paid"), inArray(productDeliveries.status, ["to_send", "sent"]))).orderBy(sql`${productDeliveries.status} = 'sent'`, asc(productOrders.paidAt)).limit(200);
export const countToSend = async (sellerId: string | null) => {
  const [r] = await db.select({ n: count() }).from(productDeliveries).innerJoin(productOrders, eq(productOrders.id, productDeliveries.orderId)).where(and(sellerId ? eq(productOrders.sellerId, sellerId) : eq(productOrders.origin, "original"), eq(productOrders.status, "paid"), eq(productDeliveries.status, "to_send")));
  return r.n;
};
/** Everything sent by tutors that is late or unanswered, so staff can step in. */
export const lateDeliveries = () =>
  db.select({ o: productOrders, d: productDeliveries, seller: users.fullName }).from(productDeliveries).innerJoin(productOrders, eq(productOrders.id, productDeliveries.orderId)).leftJoin(users, eq(users.id, productOrders.sellerId))
    .where(and(eq(productOrders.status, "paid"), eq(productOrders.origin, "tutor"), eq(productDeliveries.status, "to_send"), sql`${productDeliveries.lateToldAt} is not null`)).orderBy(desc(productOrders.paidAt)).limit(100);
