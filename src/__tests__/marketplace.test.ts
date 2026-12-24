import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const DIR = path.join(os.tmpdir(), `tutorlink-products-test-${process.pid}`);
process.env.UPLOADS_DIR = DIR;
vi.mock("@/server/flutterwave", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/flutterwave")>()), initializePayment: vi.fn(async () => ({ link: "https://checkout.flutterwave.test/x" })), verifyTransaction: vi.fn(), verifyByReference: vi.fn(), refundTransaction: vi.fn(async () => ({ id: 77, status: "completed" })) }));

import { db } from "@/db";
import { allowAdminChange } from "@/db/admin-change";
import { asMember } from "@/db/member";
import { auditLogs, bookings, creditEntries, ledgerEntries, payments, productCategories, productIssues, productOrders, products, refunds, subscriptions, users, verificationProfiles } from "@/db/schema";
import { openStored } from "@/lib/blob";
import { toKobo } from "@/lib/money";
import { clearSettingsCache, setSetting } from "@/lib/settings";
import { creditBalance, issueCredit } from "@/server/credits";
import { refundTransaction, verifyByReference, type VerifiedTransaction } from "@/server/flutterwave";
import { addContributor, capabilities, moveWork, openWork, releaseEdition, saveRights, saveWork, setPublishingRole, workForFiles } from "@/server/originals";
import { applyVerification, checkoutUrlFor, handleWebhookEvent, reconcileOpenPayments } from "@/server/payments";
import { requestableBalance } from "@/server/payouts";
import { attachUpload, bytesMatch, discardPendingFiles, libraryLink, libraryLinkValid, listFiles, ownedFile, removeFile, storeLocally, watermarkPdf } from "@/server/product-files";
import { buyProduct, expireProductOrders, libraryItem, listLibrary, openIssue, reviewProduct, salesReport, sellerDashboard, settleIssue, staffRefund } from "@/server/product-orders";
import { createProduct, decideProduct, deleteProduct, moderateProduct, openableFile, productPage, reportCopyright, searchProducts, sellerState, setOnSale, settleClaim, submitProduct, updateProduct, withdrawProduct, type ProductInput } from "@/server/products";
import { approveRefund, executeRefund, rejectRefund } from "@/server/refunds";
import { createUser, givePlan, truncateAll } from "./setup";

const boss = (id: string) => ({ id, adminRole: "super" as const, stepUpAt: new Date() });
let shelf: number, originalsShelf: number;
const details = (over: Partial<ProductInput> = {}): ProductInput => ({ title: "WAEC Maths past questions", description: "Ten years of WAEC mathematics questions with a full worked answer to each one.", categoryId: shelf, subjectId: null, level: "senior_secondary", examId: null, coverAssetId: null, length: "120 pages", priceNgn: "1000", ...over });
const pdf = async (text = "Hello") => {
  const d = await PDFDocument.create();
  d.addPage([400, 500]).drawText(text, { font: await d.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await d.save());
};
async function upload(p: { id: string; liveVersion: number }, userId: string, kind: "main" | "preview" | "rights" = "main", bytes?: Buffer, type = "application/pdf") {
  const b = bytes ?? (await pdf(crypto.randomUUID()));
  const s = await storeLocally(p.id, "file.pdf", type, b);
  return attachUpload({ product: p, userId, kind, title: "Part 1", type, pathname: s.storageKey, url: null });
}
async function seller() {
  const u = await createUser({ roles: ["tutor"] });
  await givePlan(u.id, "premium_plus");
  return u;
}
let staff: Awaited<ReturnType<typeof createUser>>;
async function onShelf(sellerId: string, over: Partial<ProductInput> = {}) {
  const p = await createProduct(sellerId, details(over));
  await upload(p, sellerId);
  await submitProduct(sellerId, p.id, true);
  await decideProduct(boss(staff.id), p.id, true, "");
  return (await db.query.products.findFirst({ where: eq(products.id, p.id) }))!;
}
let txn = 1000;
const paidOk = (ref: string, amount: string, over: Partial<VerifiedTransaction> = {}) => ({ id: ++txn, tx_ref: ref, flw_ref: `FLW-${txn}`, amount: Number(amount), currency: "NGN", status: "successful", app_fee: 14, ...over }) as VerifiedTransaction;
async function purchase(buyerId: string, productId: string, useCredits = false) {
  const { order, payment } = await buyProduct(buyerId, productId, { useCredits });
  if (payment) await applyVerification(paidOk(payment.reference, payment.amountNgn));
  return (await db.query.productOrders.findFirst({ where: eq(productOrders.id, order.id) }))!;
}
const ledger = async (orderId: string) => {
  const rows = await db.select().from(ledgerEntries).where(eq(ledgerEntries.productOrderId, orderId));
  return Object.fromEntries([...new Set(rows.map((r) => r.kind))].map((k) => [k, Number(rows.filter((r) => r.kind === k).reduce((s, r) => s + toKobo(r.amountNgn), 0n)) / 100]));
};
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "allowed";
  } catch (e) {
    for (let x = e as { code?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) if (x.code) return x.code;
    return "error";
  }
};

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`delete from platform_settings where key like 'marketplace.%' or key like 'originals.%'`);
  clearSettingsCache();
  vi.mocked(verifyByReference).mockReset();
  vi.mocked(refundTransaction).mockResolvedValue({ id: 77, status: "completed" });
  const cats = await db.select().from(productCategories);
  shelf = cats.find((c) => c.slug === "past-questions")!.id;
  originalsShelf = cats.find((c) => c.slug === "o-waec")!.id;
  staff = await createUser({ adminRole: "super", name: "Staff Person" });
});
afterAll(() => rm(DIR, { recursive: true, force: true }));

describe("who may sell", () => {
  it("is only verified tutors on Premium+, on the server and in the database", async () => {
    const free = await createUser({ roles: ["tutor"] }), prem = await createUser({ roles: ["tutor"] }), unverified = await createUser({ roles: ["tutor"], unverified: true });
    await givePlan(prem.id, "premium");
    await givePlan(unverified.id, "premium_plus");
    for (const u of [free, prem, unverified]) {
      await expect(createProduct(u.id, details())).rejects.toThrow(/Premium\+|verification/);
      expect(await code(db.insert(products).values({ origin: "tutor", sellerId: u.id, createdBy: u.id, title: "Sneaky", categoryId: shelf, priceNgn: "500" }))).toBe("TLV01");
    }
    expect(await sellerState((await seller()).id)).toMatchObject({ canSell: true, reason: null });
  });

  it("needs files, a description, the rights confirmation and somebody else's approval", async () => {
    const s = await seller();
    const p = await createProduct(s.id, details());
    await expect(submitProduct(s.id, p.id, true)).rejects.toThrow(/file/);
    await upload(p, s.id);
    await expect(submitProduct(s.id, p.id, false)).rejects.toThrow(/right/);
    await submitProduct(s.id, p.id, true);
    await expect(updateProduct(s.id, p.id, details())).rejects.toThrow(/reviewed/);
    await db.transaction(async (tx) => {
      await allowAdminChange(tx, "setup");
      await tx.update(users).set({ adminRole: "super" }).where(eq(users.id, s.id));
    });
    await expect(decideProduct(boss(s.id), p.id, true, "")).rejects.toThrow(/Someone else/);
    expect(await code(db.update(products).set({ status: "published", liveVersion: 1 }).where(eq(products.id, p.id)))).toBe("TLV01");
    await expect(decideProduct(boss(staff.id), p.id, false, "")).rejects.toThrow();
    await decideProduct(boss(staff.id), p.id, false, "Add a table of contents.");
    await expect(decideProduct({ id: staff.id, adminRole: "support" }, p.id, true, "")).rejects.toThrow();
    await submitProduct(s.id, p.id, true);
    await decideProduct(boss(staff.id), p.id, true, "");
    expect((await searchProducts({})).rows.map((r) => r.id)).toEqual([p.id]);
  });

  it("keeps other sellers out", async () => {
    const s = await seller(), other = await seller();
    const p = await onShelf(s.id);
    for (const f of [() => updateProduct(other.id, p.id, details()), () => setOnSale(other.id, p.id, false), () => deleteProduct(other.id, p.id), () => withdrawProduct(other.id, p.id)]) await expect(f()).rejects.toThrow(/not found/);
    await expect(moderateProduct({ id: other.id, adminRole: null }, p.id, "removed", "because")).rejects.toThrow();
  });

  it("when Premium+ ends: no new work at once, listings go after the grace days, buyers and earnings stay", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id), draft = await createProduct(s.id, details({ title: "Second product" }));
    const o = await purchase(b.id, p.id);
    await db.update(subscriptions).set({ endsAt: new Date(Date.now() - 86_400_000), status: "expired" }).where(eq(subscriptions.tutorId, s.id));
    await expect(createProduct(s.id, details())).rejects.toThrow(/Premium\+/);
    await expect(updateProduct(s.id, draft.id, details())).rejects.toThrow(/Premium\+/);
    await expect(submitProduct(s.id, draft.id, true)).rejects.toThrow(/Premium\+/);
    expect((await searchProducts({})).total).toBe(1);
    expect((await sellerState(s.id)).stillOnSaleUntil).toBeTruthy();
    await db.update(subscriptions).set({ endsAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(subscriptions.tutorId, s.id));
    expect((await searchProducts({})).total).toBe(0);
    const c = await createUser({ roles: ["student"] });
    await expect(buyProduct(c.id, p.id, { useCredits: false })).rejects.toThrow(/not on sale/);
    expect(await code(db.insert(productOrders).values({ reference: "X", productId: p.id, origin: "tutor", buyerId: c.id, sellerId: s.id, titleAtSale: "x", versionAtSale: 1, grossNgn: "1000", amountDueNgn: "1000", commissionPct: "10", commissionNgn: "100", sellerEarningNgn: "900", netPayableNgn: "900" }))).toBe("TLV01");
    expect((await libraryItem(b.id, o.id))?.files).toHaveLength(1);
    expect(await productPage(p.id, null)).toBeNull();
    expect((await productPage(p.id, b))?.orderId).toBe(o.id);
    expect((await sellerDashboard(s.id)).sales).toBe(1);
    // Taking something off sale needs no plan. Back on Premium+, it all returns.
    await givePlan(s.id, "premium_plus");
    expect((await searchProducts({})).total).toBe(1);
  });

  it("a tutor who loses verification leaves the shelf too", async () => {
    const s = await seller();
    await onShelf(s.id);
    await db.update(verificationProfiles).set({ status: "suspended" }).where(and(eq(verificationProfiles.userId, s.id), eq(verificationProfiles.role, "tutor")));
    expect((await searchProducts({})).total).toBe(0);
  });
});

describe("files", () => {
  it("checks what a file really is and refuses scripts, locks and macros", async () => {
    const s = await seller();
    const p = await createProduct(s.id, details());
    await expect(upload(p, s.id, "main", Buffer.from("<html>not a pdf</html>"))).rejects.toThrow(/not really/);
    const d = await PDFDocument.create();
    d.addPage();
    d.addJavaScript("x", "app.alert(1)");
    await expect(upload(p, s.id, "main", Buffer.from(await d.save()))).rejects.toThrow(/scripts/);
    await expect(upload(p, s.id, "main", Buffer.from("%PDF-1.4 broken"))).rejects.toThrow(/damaged/);
    const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    await expect(upload(p, s.id, "main", Buffer.from("PK\x03\x04[Content_Types].xml word/document.xml word/vbaProject.bin", "latin1"), docx)).rejects.toThrow(/macros/);
    await expect(upload(p, s.id, "preview", Buffer.from("x"), docx)).rejects.toThrow(/PDF, PNG or JPG/);
    expect(bytesMatch(Buffer.from("\0\0\0\x18ftypmp42", "latin1"), "video/mp4")).toBe(true);
    // An upload path from another product is refused.
    const q = await createProduct(s.id, details({ title: "Another one" }));
    const st = await storeLocally(q.id, "a.pdf", "application/pdf", await pdf());
    await expect(attachUpload({ product: p, userId: s.id, kind: "main", title: "x", type: "application/pdf", pathname: st.storageKey, url: null })).rejects.toThrow(/does not belong/);
    await expect(attachUpload({ product: q, userId: s.id, kind: "main", title: "x", type: "application/pdf", pathname: st.storageKey, url: "https://evil.example/x" })).rejects.toThrow(/does not belong/);
    expect(await listFiles(p.id, 1)).toHaveLength(0);
  });

  it("warns the reviewer when the same file is already sold by someone else", async () => {
    const a = await seller(), b = await seller(), same = await pdf("same");
    await upload(await createProduct(a.id, details()), a.id, "main", same);
    expect((await upload(await createProduct(b.id, details()), b.id, "main", same)).warnings.join()).toMatch(/another seller/);
  });

  it("keeps the approved version on sale until a change is approved", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    let p = await onShelf(s.id);
    const o = await purchase(b.id, p.id);
    const [old] = await listFiles(p.id, 1, ["main"]);
    const { waiting } = await updateProduct(s.id, p.id, { ...details({ title: "Bigger edition", priceNgn: "1500" }), notes: "Added 2026" });
    expect(waiting).toBe(true);
    const added = await upload(p, s.id);
    await removeFile(p, old.id);
    expect((await searchProducts({})).rows[0]).toMatchObject({ title: p.title, priceNgn: "1500.00" });
    expect((await libraryItem(b.id, o.id))!.files.map((f) => f.id)).toEqual([old.id]);
    expect(await ownedFile(b.id, o.id, added.id)).toBeNull();
    await submitProduct(s.id, p.id, true);
    await decideProduct(boss(staff.id), p.id, true, "");
    p = (await db.query.products.findFirst({ where: eq(products.id, p.id) }))!;
    expect(p).toMatchObject({ title: "Bigger edition", liveVersion: 2, revision: null });
    const item = (await libraryItem(b.id, o.id))!;
    expect(item.files.map((f) => f.id)).toEqual([added.id]);
    expect(item.versions[0]).toMatchObject({ version: 2, notes: "Added 2026" });
    // Dropping waiting changes puts everything back.
    await upload(p, s.id);
    await removeFile(p, added.id);
    await discardPendingFiles(p);
    expect((await listFiles(p.id, 3, ["main"])).map((f) => f.id)).toEqual([added.id]);
  });

  it("gives files only to the buyer, through links that name the person and run out", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"], name: "Adé Ọlá" }), x = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id), o = await purchase(b.id, p.id);
    const [f] = await listFiles(p.id, 1, ["main"]);
    expect(await ownedFile(b.id, o.id, f.id)).toBeTruthy();
    expect(await ownedFile(x.id, o.id, f.id)).toBeNull();
    const u = new URL(libraryLink(b.id, o.id, f.id, "download"), "http://t");
    const [until, key] = [Number(u.searchParams.get("until")), u.searchParams.get("key")!];
    expect(libraryLinkValid(b.id, o.id, f.id, "download", until, key)).toBe(true);
    expect(libraryLinkValid(x.id, o.id, f.id, "download", until, key)).toBe(false);
    expect(libraryLinkValid(b.id, o.id, f.id, "open", until, key)).toBe(false);
    expect(libraryLinkValid(b.id, o.id, f.id, "download", until + 60, key)).toBe(false);
    expect(libraryLinkValid(b.id, o.id, f.id, "download", until, key, Date.now() + 11 * 60_000)).toBe(false);
    // Main files are never open outside the library, except to the seller and reviewers.
    expect(await openableFile(f.id, null)).toBeNull();
    expect(await openableFile(f.id, { id: b.id })).toBeNull();
    expect(await openableFile(f.id, { id: s.id })).toBeTruthy();
    const marked = await PDFDocument.load(await watermarkPdf(await pdf(), { name: "Ade Ola", reference: o.reference }));
    expect(marked.getSubject()).toBe(`Licensed to Ade Ola. Order ${o.reference}. TutorLink-NG. Not for sharing or resale.`);
    const part = await openStored(f.storageKey, null, "bytes=0-4");
    expect(Buffer.from(await new Response(part.stream).arrayBuffer()).toString()).toBe("%PDF-");
    expect(part.contentRange).toMatch(/^bytes 0-4\//);
    // The member role in the database sees only its own orders.
    expect(await listLibrary(b.id)).toHaveLength(1);
    expect(await asMember(x.id, (tx) => tx.select().from(productOrders))).toHaveLength(0);
    await moderateProduct(boss(staff.id), p.id, "removed", "Copied book");
    expect(await ownedFile(b.id, o.id, f.id)).toBeNull();
  });
});

describe("buying", () => {
  it("takes the commission of the seller's plan and records every figure", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id);
    const o = await purchase(b.id, p.id);
    const { rows } = await db.execute<{ pct: string }>(sql`select commission_pct::text as pct from subscription_plans where code = 'premium_plus'`);
    const commission = (1000 * Number(rows[0].pct)) / 100;
    expect(o).toMatchObject({ status: "paid", grossNgn: "1000.00", commissionNgn: commission.toFixed(2), sellerEarningNgn: (1000 - commission).toFixed(2), netPayableNgn: (1000 - commission).toFixed(2), processingFeeNgn: "14.00", planCodeAtSale: "premium_plus" });
    expect(await ledger(o.id)).toEqual({ payment_received: 1000, processing_fee: -14, platform_commission: commission, tutor_earning: 1000 - commission });
    await expect(buyProduct(b.id, p.id, { useCredits: false })).rejects.toThrow(/already have/);
    await expect(buyProduct(s.id, p.id, { useCredits: false })).rejects.toThrow(/own product/);
    // The figures of a sale are frozen.
    expect(await code(db.update(productOrders).set({ commissionNgn: "0" }).where(eq(productOrders.id, o.id)))).not.toBe("allowed");
    expect(await code(db.delete(productOrders).where(eq(productOrders.id, o.id)))).not.toBe("allowed");
  });

  it("can put the processing fee on the seller", async () => {
    await setSetting("marketplace.fee_bearer", "seller", null);
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const o = await purchase(b.id, (await onShelf(s.id)).id);
    expect(toKobo(o.netPayableNgn)).toBe(toKobo(o.sellerEarningNgn) - 1400n);
    const l = await ledger(o.id);
    expect(l.processing_fee).toBe(0);
    expect(l.platform_commission + l.tutor_earning).toBe(986);
  });

  it("is not open to people who are not verified", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"], unverified: true });
    await expect(buyProduct(b.id, (await onShelf(s.id)).id, { useCredits: false })).rejects.toThrow(/verification/);
  });

  it("confirms nothing without the provider: wrong amount, wrong currency and failures give no access", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id);
    for (const bad of [{ amount: 10 }, { currency: "USD" }, { status: "failed" }]) {
      const { order, payment } = await buyProduct(b.id, p.id, { useCredits: false });
      await applyVerification(paidOk(payment!.reference, payment!.amountNgn, bad));
      expect((await db.query.productOrders.findFirst({ where: eq(productOrders.id, order.id) }))?.status).toBe("cancelled");
      expect(await ledger(order.id)).toEqual({});
    }
    expect(await listLibrary(b.id)).toHaveLength(0);
  });

  it("applies a webhook once, however often and in whatever order it comes", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id);
    const { order, payment } = await buyProduct(b.id, p.id, { useCredits: false });
    const v = paidOk(payment!.reference, payment!.amountNgn);
    const { verifyTransaction } = await import("@/server/flutterwave");
    vi.mocked(verifyTransaction).mockResolvedValue(v);
    const event = { event: "charge.completed", data: v };
    await Promise.all([handleWebhookEvent(event), handleWebhookEvent(event), applyVerification(v)]);
    expect(await handleWebhookEvent(event)).toEqual({ outcome: "duplicate" });
    expect((await ledger(order.id)).payment_received).toBe(1000);
    expect(await db.$count(ledgerEntries, eq(ledgerEntries.productOrderId, order.id))).toBe(4);
  });

  it("confirms by asking the provider when no webhook comes and the page was closed", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const { order, payment } = await buyProduct(b.id, (await onShelf(s.id)).id, { useCredits: false });
    await checkoutUrlFor(payment!.id);
    await db.update(payments).set({ createdAt: new Date(Date.now() - 10 * 60_000) }).where(eq(payments.id, payment!.id));
    vi.mocked(verifyByReference).mockRejectedValueOnce(new Error("not found"));
    expect(await reconcileOpenPayments()).toEqual({ checked: 1, settled: 0 });
    vi.mocked(verifyByReference).mockResolvedValueOnce(paidOk(payment!.reference, payment!.amountNgn));
    expect(await reconcileOpenPayments()).toEqual({ checked: 1, settled: 1 });
    expect((await db.query.productOrders.findFirst({ where: eq(productOrders.id, order.id) }))?.status).toBe("paid");
  });

  it("still delivers when the money comes after the checkout closed, and never keeps money for nothing", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id);
    const first = await buyProduct(b.id, p.id, { useCredits: false });
    expect(await expireProductOrders(new Date(Date.now() + 2 * 3_600_000))).toBe(1);
    await applyVerification(paidOk(first.payment!.reference, "1000"));
    expect((await db.query.productOrders.findFirst({ where: eq(productOrders.id, first.order.id) }))?.status).toBe("paid");
    // A second, older checkout is paid as well: that money goes to finance as a refund.
    await db.insert(payments).values({ reference: "OLD", userId: b.id, purpose: "product", productOrderId: (await db.insert(productOrders).values({ reference: "OLD", productId: p.id, origin: "tutor", buyerId: b.id, sellerId: s.id, titleAtSale: "x", versionAtSale: 1, grossNgn: "1000", amountDueNgn: "1000", commissionPct: "0", commissionNgn: "0", sellerEarningNgn: "1000", netPayableNgn: "1000" }).returning())[0].id, amountNgn: "1000" });
    await applyVerification(paidOk("OLD", "1000"));
    const [r] = await db.select().from(refunds);
    expect(r).toMatchObject({ amountNgn: "1000.00", status: "requested", productOrderId: null });
    expect(await db.$count(productOrders, eq(productOrders.status, "paid"))).toBe(1);
  });

  it("opens a refund when a session is paid after its slot was released", async () => {
    const b = await createUser({ roles: ["student"] });
    const [pay] = await db.insert(payments).values({ reference: "BK-LATE", userId: b.id, purpose: "booking", amountNgn: "5000", status: "cancelled", failureReason: "Hold expired" }).returning();
    await applyVerification(paidOk("BK-LATE", "5000", { status: "failed" }));
    expect((await db.query.payments.findFirst({ where: eq(payments.id, pay.id) }))?.status).toBe("cancelled");
    await applyVerification(paidOk("BK-LATE", "5000"));
    expect((await db.query.payments.findFirst({ where: eq(payments.id, pay.id) }))?.status).toBe("successful");
    expect(await db.select().from(refunds)).toHaveLength(1);
    expect(await db.$count(bookings)).toBe(0);
  });

  it("lets credits pay their share, and gives them back when a checkout is dropped", async () => {
    await setSetting("marketplace.credit_pct", 40, null);
    const s = await seller(), b = await createUser({ roles: ["student"] });
    await issueCredit({ userId: b.id, amountNgn: "900", type: "promotional", source: "test", reason: "t", idempotencyKey: crypto.randomUUID() });
    const p = await onShelf(s.id);
    const a = await buyProduct(b.id, p.id, { useCredits: true });
    expect(a.order).toMatchObject({ creditNgn: "400.00", amountDueNgn: "600.00" });
    expect(await creditBalance(b.id)).toBe("500.00");
    const again = await buyProduct(b.id, p.id, { useCredits: true });
    expect(await creditBalance(b.id)).toBe("500.00");
    await applyVerification(paidOk(again.payment!.reference, "600"));
    const o = (await db.query.productOrders.findFirst({ where: eq(productOrders.id, again.order.id) }))!;
    // The platform pays for the discount; the seller earns on the full price.
    expect(toKobo(o.sellerEarningNgn) + toKobo(o.commissionNgn)).toBe(100_000n);
    expect((await sellerDashboard(s.id)).gross).toBe("1000.00");
  });

  it("holds a sale for some days before it can be withdrawn", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const o = await purchase(b.id, (await onShelf(s.id)).id);
    expect(await requestableBalance(s.id)).toMatchObject({ requestable: "0.00", held: o.netPayableNgn });
    await db.update(productOrders).set({ payableFrom: new Date(Date.now() - 1000) }).where(eq(productOrders.id, o.id));
    expect((await requestableBalance(s.id)).requestable).toBe(o.netPayableNgn);
  });
});

describe("problems and refunds", () => {
  it("runs from the buyer's report to finance, then closes access and reverses both shares", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id), o = await purchase(b.id, p.id);
    await reviewProduct(b.id, o.id, 2, "Pages missing");
    await openIssue(b.id, o.id, "wrong_file", "Half of the pages are missing from the file.");
    await expect(openIssue(b.id, o.id, "wrong_file", "Half of the pages are missing from the file.")).rejects.toThrow(/already/);
    const [i] = await db.select().from(productIssues);
    await expect(settleIssue({ id: b.id, adminRole: "support" }, i.id, true, "Refund it")).rejects.toThrow();
    await settleIssue(boss(staff.id), i.id, true, "The file is incomplete.");
    expect(await listLibrary(b.id)).toHaveLength(1);
    const [r] = await db.select().from(refunds);
    expect(r).toMatchObject({ status: "requested", productOrderId: o.id, amountNgn: "1000.00" });
    await approveRefund(staff.id, r.id);
    await executeRefund(staff.id, r.id);
    await executeRefund(staff.id, r.id).catch(() => undefined);
    expect(await listLibrary(b.id)).toHaveLength(0);
    expect(await ledger(o.id)).toEqual({ payment_received: 1000, processing_fee: -14, platform_commission: 0, tutor_earning: Number(o.netPayableNgn), refund: -1000 - Number(o.netPayableNgn) });
    expect((await requestableBalance(s.id)).available).toBe("0.00");
    expect((await db.query.productIssues.findFirst())?.status).toBe("refunded");
    const rep = await salesReport("tutor", new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000));
    expect(rep).toMatchObject({ sales: 0, refundedCount: 1, refunded: "1000.00", net: "-14.00" });
    // They may buy it again later.
    await expect(buyProduct(b.id, p.id, { useCredits: false })).resolves.toBeTruthy();
  });

  it("a refund that finance refuses leaves the buyer with the product", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] });
    const o = await purchase(b.id, (await onShelf(s.id)).id);
    await staffRefund(boss(staff.id), o.id, "Goodwill refund");
    await expect(staffRefund(boss(staff.id), o.id, "Goodwill refund")).rejects.toThrow(/already with finance/);
    const [r] = await db.select().from(refunds);
    await rejectRefund(staff.id, r.id, "Not needed after all");
    expect(await listLibrary(b.id)).toHaveLength(1);
  });

  it("returns credits at once when nothing was paid by card", async () => {
    await setSetting("marketplace.credit_pct", 100, null);
    const s = await seller(), b = await createUser({ roles: ["student"] });
    await issueCredit({ userId: b.id, amountNgn: "1000", type: "promotional", source: "test", reason: "t", idempotencyKey: crypto.randomUUID() });
    const { order, payment } = await buyProduct(b.id, (await onShelf(s.id)).id, { useCredits: true });
    expect(payment).toBeNull();
    expect(order.status).toBe("paid");
    await staffRefund(boss(staff.id), order.id, "Wrong product");
    expect(await creditBalance(b.id)).toBe("1000.00");
    expect(await db.$count(creditEntries, eq(creditEntries.userId, b.id))).toBe(3);
  });

  it("only buyers review, once each", async () => {
    const s = await seller(), b = await createUser({ roles: ["student"] }), x = await createUser({ roles: ["student"] });
    const p = await onShelf(s.id), o = await purchase(b.id, p.id);
    await expect(reviewProduct(x.id, o.id, 5, "")).rejects.toThrow(/Only buyers/);
    await reviewProduct(b.id, o.id, 5, "Clear");
    await reviewProduct(b.id, o.id, 4, "Clear, some typos");
    expect(await productPage(p.id, null)).toMatchObject({ rating: "4.00", ratings: 1 });
  });

  it("an upheld copyright report removes the product", async () => {
    const s = await seller();
    const p = await onShelf(s.id);
    await reportCopyright(null, { productId: p.id, name: "Ngozi Book", email: "ngozi@example.com", work: "Pages 3 to 40 are from my textbook.", evidence: "ISBN on request" }, "ip");
    const claim = (await db.query.copyrightClaims.findFirst())!;
    await settleClaim(boss(staff.id), claim.id, true, "Pages match the book.");
    expect((await db.query.products.findFirst({ where: eq(products.id, p.id) }))?.status).toBe("removed");
    await expect(settleClaim(boss(staff.id), claim.id, false, "Again please")).rejects.toThrow(/settled/);
    expect(await db.$count(auditLogs, eq(auditLogs.action, "product.remove"))).toBe(1);
  });
});

describe("TutorLink Originals", () => {
  const work = (over: Partial<ProductInput> = {}) => details({ title: "TutorLink WAEC Physics", categoryId: originalsShelf, priceNgn: "2000", ...over });
  async function team() {
    const [author, editor, reviewer] = [await createUser({ roles: ["student"], name: "Ama Author" }), await createUser({ roles: ["student"] }), await createUser({ roles: ["student"] })];
    await setPublishingRole(boss(staff.id), author.email, "author", true);
    await setPublishingRole(boss(staff.id), editor.email, "editor", true);
    await setPublishingRole(boss(staff.id), reviewer.email, "academic_reviewer", true);
    const as = (u: { id: string }) => ({ id: u.id, adminRole: null });
    return { author: as(author), editor: as(editor), reviewer: as(reviewer) };
  }

  it("moves through editorial and academic review with a different person at each step", async () => {
    const t = await team();
    const p = await saveWork(t.author, null, work());
    await expect(moveWork(t.author, p.id, "submitted", "")).rejects.toThrow(/Upload/);
    await upload(p, t.author.id);
    await moveWork(t.author, p.id, "submitted", "");
    await expect(moveWork(t.author, p.id, "editorial_review", "")).rejects.toThrow(/not open/);
    await expect(saveWork(t.author, p.id, work())).rejects.toThrow(/not open/);
    await moveWork(t.editor, p.id, "editorial_review", "");
    await expect(moveWork(t.editor, p.id, "rejected", "")).rejects.toThrow(/change/);
    await moveWork(t.editor, p.id, "academic_review", "");
    await expect(moveWork(t.editor, p.id, "approved", "")).rejects.toThrow(/not open/);
    await moveWork(t.reviewer, p.id, "approved", "");
    await expect(moveWork(t.reviewer, p.id, "published", "")).rejects.toThrow(/not open/);
    await expect(moveWork(boss(staff.id), p.id, "published", "")).rejects.toThrow(/basis/);
    await saveRights(boss(staff.id), p.id, { basis: "owned", holder: "", note: "Staff work", transferred: false, expiresOn: null });
    await moveWork(boss(staff.id), p.id, "published", "");
    const page = await productPage(p.id, null);
    expect(page).toMatchObject({ origin: "original", seller: null });
    expect(page!.people[0]).toMatchObject({ name: "Ama Author", role: "author" });
    await addContributor(boss(staff.id), p.id, { name: "Bola Editor", email: "", role: "editor", credited: true, terms: "" });
    expect((await openWork(t.author, p.id))?.events.length).toBeGreaterThan(4);
  });

  it("never treats commissioned work as ours without a signed transfer", async () => {
    const p = await saveWork(boss(staff.id), null, work());
    await upload(p, staff.id);
    for (const to of ["submitted", "editorial_review", "academic_review", "approved"] as const) await moveWork(boss(staff.id), p.id, to, "");
    await expect(saveRights(boss(staff.id), p.id, { basis: "commissioned", holder: "Chidi Writer", note: "", transferred: true, expiresOn: null })).rejects.toThrow(/signed/);
    expect(await saveRights(boss(staff.id), p.id, { basis: "commissioned", holder: "Chidi Writer", note: "", transferred: false, expiresOn: null })).toMatch(/signed/);
    await expect(moveWork(boss(staff.id), p.id, "published", "")).rejects.toThrow(/signed/);
    expect(await code(db.update(products).set({ status: "published", liveVersion: 1 }).where(eq(products.id, p.id)))).toBe("TLV01");
    await upload(await workForFiles(boss(staff.id), p.id, "rights"), staff.id, "rights");
    expect(await saveRights(boss(staff.id), p.id, { basis: "commissioned", holder: "Chidi Writer", note: "", transferred: true, expiresOn: null })).toBeNull();
    await moveWork(boss(staff.id), p.id, "published", "");
    // The agreement is never a file buyers or authors can see.
    const [doc] = await listFiles(p.id, 1, ["rights"]);
    expect(await openableFile(doc.id, { id: crypto.randomUUID() })).toBeNull();
    // A licence that runs out takes the work off the shelf by itself.
    await saveRights(boss(staff.id), p.id, { basis: "licensed", holder: "Chidi Writer", note: "", transferred: false, expiresOn: "2099-01-01" });
    expect((await searchProducts({ origin: "original" })).total).toBe(1);
    await db.update(products).set({ rightsExpiresOn: "2020-01-01" }).where(eq(products.id, p.id));
    expect((await searchProducts({ origin: "original" })).total).toBe(0);
  });

  it("earns the platform the full price, apart from marketplace commission", async () => {
    const p = await saveWork(boss(staff.id), null, work());
    await upload(p, staff.id);
    await saveRights(boss(staff.id), p.id, { basis: "owned", holder: "", note: "", transferred: false, expiresOn: null });
    for (const to of ["submitted", "editorial_review", "academic_review", "approved", "published"] as const) await moveWork(boss(staff.id), p.id, to, "");
    const b = await createUser({ roles: ["student"] }), s = await seller();
    await issueCredit({ userId: b.id, amountNgn: "5000", type: "promotional", source: "test", reason: "t", idempotencyKey: crypto.randomUUID() });
    const o = await purchase(b.id, p.id, true);
    expect(o).toMatchObject({ sellerId: null, commissionNgn: "0.00", sellerEarningNgn: "0.00", creditNgn: "1000.00", grossNgn: "2000.00" });
    expect(await ledger(o.id)).toEqual({ payment_received: 1000, processing_fee: -14, originals_sale: 2000 });
    await purchase(b.id, (await onShelf(s.id)).id);
    const range = [new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000)] as const;
    expect(await salesReport("original", ...range)).toMatchObject({ sales: 1, gross: "2000.00", commission: "0.00", net: "986.00" });
    expect(await salesReport("tutor", ...range)).toMatchObject({ sales: 1, gross: "1000.00", sellerEarnings: expect.any(String) });
    // A new edition reaches earlier buyers.
    const live = (await db.query.products.findFirst({ where: eq(products.id, p.id) }))!;
    await expect(releaseEdition(boss(staff.id), p.id, "New chapter", true)).rejects.toThrow(/Nothing has changed/);
    await upload(live, staff.id);
    await releaseEdition(boss(staff.id), p.id, "New chapter", true);
    expect((await libraryItem(b.id, o.id))!.files).toHaveLength(2);
  });

  it("is closed to everyone else, tutors and Premium+ sellers included", async () => {
    const s = await seller();
    expect((await capabilities({ id: s.id, adminRole: null })).any).toBe(false);
    await expect(saveWork({ id: s.id, adminRole: null }, null, work())).rejects.toThrow(/permission/);
    expect(await code(db.insert(products).values({ origin: "original", createdBy: s.id, title: "Fake Original", categoryId: originalsShelf, priceNgn: "500" }))).toBe("TLV01");
    const p = await saveWork(boss(staff.id), null, work());
    expect(await openWork({ id: s.id, adminRole: null }, p.id)).toBeNull();
    const t = await team();
    expect(await openWork(t.author, p.id)).toBeNull();
    await expect(createProduct(s.id, details({ categoryId: originalsShelf }))).rejects.toThrow(/kind of material/);
  });
});
