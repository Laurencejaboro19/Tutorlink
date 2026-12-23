import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const DIR = await mkdtemp(join(tmpdir(), "tl-print-"));
process.env.LOCAL_DOCUMENT_DIR = DIR;
vi.mock("@/server/flutterwave", async (orig) => ({ ...(await orig<typeof import("@/server/flutterwave")>()), refundTransaction: vi.fn(), verifyByReference: vi.fn() }));

import { db } from "@/db";
import { asMember } from "@/db/member";
import { payments, productCategories, productDeliveries, productOrders, products, refunds } from "@/db/schema";
import { quoteOrder } from "@/lib/product-quote";
import { deliveryRound, eraseOldAddresses, listToSend, markArrived, markSent, saveDeliveryTerms } from "@/server/deliveries";
import type { VerifiedTransaction } from "@/server/flutterwave";
import { applyVerification } from "@/server/payments";
import { attachUpload, storeLocally } from "@/server/product-files";
import { buyProduct, expireProductOrders, heldProductEarnings, libraryItem, openIssue, reviewProduct, staffRefund } from "@/server/product-orders";
import { createProduct, decideProduct, submitProduct, type Product } from "@/server/products";
import { packageForPass, packagePass, REVIEW } from "@/server/web-packages";
import { createUser, givePlan, truncateAll } from "./setup";

const DAY = 86_400_000;
let shelf: number, staff: Awaited<ReturnType<typeof createUser>>;
const boss = (id: string) => ({ id, adminRole: "super" as const, stepUpAt: new Date() });
const address = { name: "Ada Obi", phone: "0803 123 4567", address: "12 Allen Avenue, Ikeja", state: "Lagos", note: "" };
const fresh = async (id: string) => (await db.query.products.findFirst({ where: eq(products.id, id) }))!;
const orderOf = async (id: string) => (await db.query.productOrders.findFirst({ where: eq(productOrders.id, id) }))!;
const wayOf = async (id: string) => (await db.query.productDeliveries.findFirst({ where: eq(productDeliveries.orderId, id) }))!;
const terms = (p: Product, d: Partial<{ stock: number; was: number | null; deliveryFeeNgn: string; deliveryNote: string }> = {}) => db.transaction((tx) => saveDeliveryTerms(tx, p, { stock: 5, was: p.stock, deliveryFeeNgn: "1500", deliveryNote: "By GIG to all states, 3 days", ...d }));
async function file(p: Product, userId: string, kind: "main" | "preview", type = "application/pdf", bytes?: Buffer) {
  const d = await PDFDocument.create();
  d.addPage();
  const s = await storeLocally(p.id, "f", type, bytes ?? Buffer.from(await d.save()));
  return attachUpload({ product: p, userId, kind, title: "Sample", type, pathname: s.storageKey, url: null });
}
async function seller() {
  const u = await createUser({ roles: ["tutor"] });
  await givePlan(u.id, "premium_plus");
  return u;
}
const make = (sellerId: string, delivery: "digital" | "physical" = "physical") => createProduct(sellerId, { title: "Printed WAEC workbook", description: "A bound workbook with two hundred questions and worked answers.", categoryId: shelf, subjectId: null, level: null, examId: null, coverAssetId: null, length: "120 pages", priceNgn: "4000", delivery });
async function onShelf(sellerId: string, stock = 5) {
  const p = await make(sellerId);
  await file(p, sellerId, "preview");
  await terms(p, { stock });
  await submitProduct(sellerId, p.id, true);
  await decideProduct(boss(staff.id), p.id, true, "");
  return fresh(p.id);
}
let txn = 5000;
const pay = (p: { reference: string; amountNgn: string }) => applyVerification({ id: ++txn, tx_ref: p.reference, flw_ref: `F-${txn}`, amount: Number(p.amountNgn), currency: "NGN", status: "successful", app_fee: 0 } as VerifiedTransaction);
async function purchase(buyerId: string, productId: string, quantity = 1) {
  const { order, payment } = await buyProduct(buyerId, productId, { useCredits: false, quantity, address });
  await pay(payment!);
  return orderOf(order.id);
}

beforeAll(async () => void (process.env.FLUTTERWAVE_MODE = "test"));
beforeEach(async () => {
  await truncateAll();
  shelf = (await db.select().from(productCategories)).find((c) => c.slug === "workbooks")!.id;
  staff = await createUser({ adminRole: "super" });
});
afterAll(() => rm(DIR, { recursive: true, force: true }));

describe("the price of an order", () => {
  it("counts copies and delivery, and credits only against the copies", () => {
    expect(quoteOrder({ priceNgn: "4000", quantity: 3, deliveryFeeNgn: "1500", balance: "99999", pct: 50 })).toMatchObject({ items: "12000.00", gross: "13500.00", credit: "6000.00", due: "7500.00" });
    expect(quoteOrder({ priceNgn: "150.00", balance: "150.00", pct: 100 })).toMatchObject({ credit: "150.00", due: "0.00" });
    expect(quoteOrder({ priceNgn: "150.00", balance: "100.00", pct: 100 })).toMatchObject({ credit: "50.00", due: "100.00" });
  });
});

describe("printed goods", () => {
  it("need sample pages, copies and a way to send before they go to review", async () => {
    const s = await seller(), p = await make(s.id);
    await expect(submitProduct(s.id, p.id, true)).rejects.toThrow(/sample pages/);
    await file(p, s.id, "preview");
    await expect(submitProduct(s.id, p.id, true)).rejects.toThrow(/copies/);
    await expect(terms(p, { deliveryNote: "Call me on 0803 123 4567" })).rejects.toThrow(/phone/);
    await expect(terms(p, { stock: -1 })).rejects.toThrow(/copies/);
    await terms(p);
    await expect(terms(await fresh(p.id), { stock: 9, was: 7 })).rejects.toThrow(/You now have 5/);
    await submitProduct(s.id, p.id, true);
    const digital = await make(s.id, "digital");
    await expect(terms(digital)).rejects.toThrow(/download/);
  });

  it("take money for copies and delivery, with commission on the copies only", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] }), p = await onShelf(s.id);
    await expect(buyProduct(b.id, p.id, { useCredits: false, quantity: 1, address: { ...address, phone: "12" } })).rejects.toThrow(/phone/);
    await expect(buyProduct(b.id, p.id, { useCredits: false, quantity: 11, address })).rejects.toThrow(/1 to 10/);
    expect((await fresh(p.id)).stock).toBe(5);
    const o = await purchase(b.id, p.id, 2);
    expect(o).toMatchObject({ grossNgn: "9500.00", deliveryFeeNgn: "1500.00", quantity: 2, status: "paid" });
    expect(Number(o.commissionNgn)).toBeCloseTo((8000 * Number(o.commissionPct)) / 100);
    expect(Number(o.sellerEarningNgn)).toBeCloseTo(9500 - Number(o.commissionNgn));
    expect((await fresh(p.id)).stock).toBe(3);
    expect(await heldProductEarnings(s.id)).toBe(o.netPayableNgn);
    // The same buyer can order again, unlike with a download.
    await purchase(b.id, p.id);
    await expect(buyProduct(b.id, p.id, { useCredits: false, quantity: 3, address })).rejects.toThrow(/not enough copies/);
  });

  it("never sell the last copy twice, and put unpaid copies back", async () => {
    const s = await seller(), p = await onShelf(s.id, 1);
    const [a, b] = await Promise.all([createUser({ roles: ["student"] }), createUser({ roles: ["student"] })]);
    const both = await Promise.allSettled([a, b].map((u) => buyProduct(u.id, p.id, { useCredits: false, quantity: 1, address })));
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const won = both.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof buyProduct>>>;
    expect(await expireProductOrders(new Date(Date.now() + 2 * 3600_000))).toBe(1);
    expect((await fresh(p.id)).stock).toBe(1);
    expect((await wayOf(won.value.order.id)).status).toBe("cancelled");
    // Somebody else takes it; the first buyer's late payment is then sent back, not kept.
    const c = await createUser({ roles: ["student"] });
    await purchase(c.id, p.id);
    await pay(won.value.payment!);
    expect((await orderOf(won.value.order.id)).status).toBe("cancelled");
    expect(await db.select().from(refunds).where(eq(refunds.paymentId, won.value.payment!.id))).toHaveLength(1);
    expect((await fresh(p.id)).stock).toBe(0);
  });

  it("are sent by their seller only, and pay out after they arrive", async () => {
    const [s, other, b, x] = [await seller(), await seller(), await createUser({ roles: ["student"] }), await createUser({ roles: ["student"] })];
    const p = await onShelf(s.id), o = await purchase(b.id, p.id);
    expect((await listToSend(s.id))[0].d).toMatchObject({ name: "Ada Obi", phone: "08031234567", status: "to_send" });
    expect(await listToSend(other.id)).toHaveLength(0);
    for (const who of [other.id, b.id]) await expect(markSent({ id: who, adminRole: null }, o.id, "GIG 123")).rejects.toThrow(/not found/);
    await expect(markSent({ id: s.id, adminRole: null }, o.id, "")).rejects.toThrow(/how you sent/);
    await markSent({ id: s.id, adminRole: null }, o.id, "GIG 123");
    await expect(reviewProduct(b.id, o.id, 5, "Good")).rejects.toThrow(/arrived/);
    await expect(markArrived(x.id, o.id)).rejects.toThrow(/not found/);
    expect((await orderOf(o.id)).payableFrom!.getTime()).toBeGreaterThan(Date.now() + 300 * DAY);
    await markArrived(b.id, o.id);
    const from = (await orderOf(o.id)).payableFrom!.getTime();
    expect(from).toBeGreaterThan(Date.now() + 6 * DAY);
    expect(from).toBeLessThan(Date.now() + 8 * DAY);
    await reviewProduct(b.id, o.id, 5, "Good");
    // Another buyer's address is never readable, even past our own code.
    expect(await asMember(x.id, (tx) => tx.select().from(productDeliveries))).toHaveLength(0);
    expect(await asMember(b.id, (tx) => tx.select().from(productDeliveries))).toHaveLength(1);
    await expect(db.update(productDeliveries).set({ status: "to_send" }).where(eq(productDeliveries.orderId, o.id))).rejects.toThrow();
    expect(await eraseOldAddresses()).toBe(0);
    expect(await eraseOldAddresses(new Date(Date.now() + 91 * DAY))).toBe(1);
    expect((await wayOf(o.id)).address).toBe("Erased");
  });

  it("tell both sides when late, count as arrived in the end, but not while there is a problem", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] }), p = await onShelf(s.id);
    const [o, bad] = [await purchase(b.id, p.id), await purchase(b.id, p.id)];
    expect(await deliveryRound(new Date(Date.now() + 6 * DAY))).toMatchObject({ late: 2, arrived: 0 });
    expect(await deliveryRound(new Date(Date.now() + 7 * DAY))).toMatchObject({ late: 0 });
    for (const x of [o, bad]) await markSent({ id: s.id, adminRole: null }, x.id, "GIG 123");
    await expect(openIssue(b.id, bad.id, "cannot_open", "I cannot open this file at all.")).rejects.toThrow(/Choose/);
    await openIssue(b.id, bad.id, "not_arrived", "Nothing has come to my house yet.");
    expect(await deliveryRound(new Date(Date.now() + 15 * DAY))).toMatchObject({ arrived: 1 });
    expect((await wayOf(o.id)).arrivedHow).toBe("time");
    expect((await wayOf(bad.id)).status).toBe("sent");
  });

  it("go back on the shelf when refunded before sending, and not after", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] }), p = await onShelf(s.id);
    const { onProductRefunded } = await import("@/server/product-orders");
    const [first, second] = [await purchase(b.id, p.id, 2), await purchase(b.id, p.id)];
    expect((await fresh(p.id)).stock).toBe(2);
    await staffRefund(boss(staff.id), first.id, "Seller cannot send it");
    expect(await db.select().from(refunds).where(eq(refunds.productOrderId, first.id))).toMatchObject([{ amountNgn: "9500.00" }]);
    await db.transaction((tx) => onProductRefunded(tx, first.id, staff.id));
    expect((await fresh(p.id)).stock).toBe(4);
    await markSent({ id: s.id, adminRole: null }, second.id, "GIG 9");
    await db.transaction((tx) => onProductRefunded(tx, second.id, staff.id));
    expect((await fresh(p.id)).stock).toBe(4);
    expect((await wayOf(second.id)).status).toBe("sent");
  });

  it("are guarded by the database too", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] }), p = await onShelf(s.id);
    const row = { reference: "X-1", productId: p.id, origin: "tutor" as const, buyerId: b.id, sellerId: s.id, titleAtSale: "x", versionAtSale: 1, commissionPct: "0", commissionNgn: "0", creditNgn: "0" };
    const put = (v: object) => db.insert(productOrders).values({ ...row, delivery: "physical", quantity: 1, deliveryFeeNgn: "0", grossNgn: "4000", amountDueNgn: "4000", sellerEarningNgn: "4000", netPayableNgn: "4000", ...v });
    await expect(put({})).rejects.toThrow();
    await expect(put({ delivery: "digital" })).rejects.toThrow();
    await expect(db.update(products).set({ stock: -1 }).where(eq(products.id, p.id))).rejects.toThrow();
    await expect(db.update(products).set({ delivery: "digital" }).where(eq(products.id, p.id))).rejects.toThrow();
    expect(await db.$count(payments)).toBe(0);
  });
});

describe("a pass to run an interactive package", () => {
  it("works for its buyer and its reviewers, for two hours, for that file", async () => {
    const [s, b, x] = [await seller(), await createUser({ roles: ["student"] }), await createUser({ roles: ["student"] })];
    const p = await make(s.id, "digital");
    const zip = Buffer.from(zipSync({ "index.html": strToU8("<html><body>Quiz</body></html>") }));
    const f = await file(p, s.id, "main", "application/zip", zip);
    await submitProduct(s.id, p.id, true);
    await decideProduct(boss(staff.id), p.id, true, "");
    const o = await purchase(b.id, p.id);
    const pass = packagePass(o.id, f.id, b.id);
    expect((await packageForPass(pass))?.reference).toBe(o.reference);
    expect((await libraryItem(b.id, o.id))!.files).toHaveLength(1);
    expect(await packageForPass(pass, Date.now() + 3 * 3600_000)).toBeNull();
    expect(await packageForPass(pass.replace(b.id, x.id))).toBeNull();
    expect(await packageForPass(packagePass(o.id, f.id, x.id))).toBeNull();
    expect(await packageForPass(packagePass(REVIEW, f.id, x.id))).toBeNull();
    for (const who of [s.id, staff.id]) expect(await packageForPass(packagePass(REVIEW, f.id, who))).toBeTruthy();
    await db.transaction(async (tx) => (await tx.execute(sql`select set_config('app.staff_edit', '1', true)`), await tx.update(products).set({ status: "removed" }).where(eq(products.id, p.id))));
    expect(await packageForPass(pass)).toBeNull();
  });
});
