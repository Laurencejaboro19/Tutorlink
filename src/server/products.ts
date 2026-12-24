import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { copyrightClaims, exams, productCategories, productContributors, productEvents, productFiles, productOrders, productReviews, products, productVersions, subjects, subscriptions, users, type ProductDetails } from "@/db/schema";
import { audit } from "@/lib/audit";
import { emailSchema } from "@/lib/validation";
import { assertFeature } from "@/lib/features";
import { compareNgn, ngn, toKobo, type Ngn } from "@/lib/money";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { getSettings } from "@/lib/settings";
import { isVerified } from "./access";
import { requirePermission, type AdminActor } from "./admin";
import { removeMedia, saveMedia } from "./media";
import { entitlement, getActivePlan } from "./plans";
import { discardPendingFiles, listFiles, nextVersion } from "./product-files";
import { assertScanned } from "./scanning";

/**
 * The educational marketplace: what tutors sell and how it gets on sale.
 *
 *   draft → submitted → published ⇄ approved (taken off sale by the seller)
 *                    ↘ rejected → (edit) → submitted
 *   published → suspended | removed (staff)
 *
 * Changing something already on sale makes a "revision": buyers keep the approved version until
 * staff approve the new one. Selling needs Premium+ and verification at the moment of every
 * write (server here, database trigger tl_guard_product behind it). When Premium+ ends the
 * tutor can no longer add, change or submit; listings leave the shelf after the days of grace;
 * buyers, orders and earnings are never touched. Commission always comes from the seller's plan.
 */

export type Product = typeof products.$inferSelect;
export type ProductStatus = Product["status"];
export const PRODUCT_STATUS: Record<ProductStatus, { label: string; tone: "neutral" | "brand" | "success" | "warning" | "danger" }> = {
  draft: { label: "Draft", tone: "neutral" },
  in_development: { label: "In development", tone: "neutral" },
  submitted: { label: "Submitted for review", tone: "warning" },
  editorial_review: { label: "Under editorial review", tone: "warning" },
  academic_review: { label: "Under academic review", tone: "warning" },
  rejected: { label: "Needs changes", tone: "danger" },
  approved: { label: "Approved, not on sale", tone: "brand" },
  published: { label: "On sale", tone: "success" },
  suspended: { label: "Suspended", tone: "danger" },
  removed: { label: "Removed", tone: "danger" },
  archived: { label: "Archived", tone: "neutral" },
};
export const RIGHTS_STATEMENT = "I made this material, or I have written permission from its owner to sell it. It does not copy anyone else's book, notes, questions or pictures without permission. I understand that TutorLink-NG removes material that breaks copyright and can close a seller's shop.";

export type ProductInput = ProductDetails & { priceNgn: string; delivery?: "digital" | "physical" };

/** On sale to the public right now. The seller's plan and verification are read live, so a lapse needs no job. */
export const onSale = sql`(${products.status} = 'published' and ((${products.origin} = 'original' and coalesce(${products.rightsExpiresOn} >= current_date, true)) or (${products.origin} = 'tutor' and tl_seller_open(${products.sellerId}) and not exists (select 1 from users off where off.id = ${products.sellerId} and off.deactivated_at is not null))))`;

/* ------------------------------------------------------------------ */
/* Who may sell                                                        */
/* ------------------------------------------------------------------ */

export type SellerState = { canSell: boolean; premiumPlus: boolean; verified: boolean; reason: string | null; stillOnSaleUntil: Date | null; commissionPct: string };
export async function sellerState(userId: string, exec: Tx | typeof db = db): Promise<SellerState> {
  const [ent, verified, { plan }, [last], s] = await Promise.all([
    entitlement(userId, "marketplace.sell", exec),
    isVerified(userId, ["tutor"], exec),
    getActivePlan(userId, exec as Tx),
    exec.select({ endsAt: subscriptions.endsAt }).from(subscriptions).where(and(eq(subscriptions.tutorId, userId), eq(subscriptions.planCode, "premium_plus"), inArray(subscriptions.status, ["active", "expired"]))).orderBy(desc(subscriptions.endsAt)).limit(1),
    getSettings(["marketplace.lapse_grace_days"]),
  ]);
  const until = !ent.allowed && last ? new Date(last.endsAt.getTime() + s["marketplace.lapse_grace_days"] * 86_400_000) : null;
  return {
    canSell: ent.allowed && verified,
    premiumPlus: ent.allowed,
    verified,
    reason: !ent.allowed ? "Selling learning materials is part of the Premium+ plan." : !verified ? "Complete your tutor verification to sell learning materials." : null,
    stillOnSaleUntil: until && until > new Date() ? until : null,
    commissionPct: plan.commissionPct,
  };
}
async function assertSeller(userId: string) {
  await assertFeature("marketplace");
  const s = await sellerState(userId);
  if (!s.canSell) throw new DomainError(s.reason!, "seller_locked");
  return s;
}

export async function ownProduct(userId: string, id: string, exec: Tx | typeof db = db): Promise<Product> {
  const p = /^[0-9a-f-]{36}$/i.test(id) ? (await exec.select().from(products).where(and(eq(products.id, id), eq(products.sellerId, userId), eq(products.origin, "tutor"))))[0] : null;
  if (!p || p.status === "removed") throw new DomainError("Product not found.");
  return p;
}

/** What a seller may still edit, and whether edits wait behind the version on sale. */
export const isLive = (p: Pick<Product, "liveVersion">) => p.liveVersion > 0;
export const isLocked = (p: Pick<Product, "status" | "revisionStatus">) => p.status === "submitted" || p.status === "suspended" || p.status === "removed" || p.revisionStatus === "submitted";

/* ------------------------------------------------------------------ */
/* Checking details                                                    */
/* ------------------------------------------------------------------ */

export async function checkPrice(raw: string): Promise<Ngn> {
  let price: Ngn;
  try {
    price = ngn(raw || "0");
  } catch {
    throw new DomainError("Enter a price in naira.");
  }
  const s = await getSettings(["marketplace.min_price_ngn", "marketplace.max_price_ngn"]);
  if (toKobo(price) < 0n) throw new DomainError("Enter a price in naira.");
  if (toKobo(price) > 0n && compareNgn(price, ngn(s["marketplace.min_price_ngn"])) < 0) throw new DomainError(`Set a price of at least ₦${s["marketplace.min_price_ngn"]}, or 0 to give it away.`);
  if (compareNgn(price, ngn(s["marketplace.max_price_ngn"])) > 0) throw new DomainError(`The highest price is ₦${Number(s["marketplace.max_price_ngn"]).toLocaleString("en-NG")}.`);
  return price;
}

export async function checkDetails(d: ProductDetails, scope: "marketplace" | "originals", exec: Tx | typeof db = db): Promise<ProductDetails> {
  const title = d.title.trim();
  if (title.length < 5) throw new DomainError("Give it a title of at least 5 letters.");
  const [cat] = await exec.select().from(productCategories).where(and(eq(productCategories.id, d.categoryId), eq(productCategories.scope, scope), eq(productCategories.active, true)));
  if (!cat) throw new DomainError("Choose what kind of material it is.");
  if (d.subjectId && !(await exec.query.subjects.findFirst({ where: eq(subjects.id, d.subjectId), columns: { id: true } }))) throw new DomainError("Choose a subject from the list.");
  if (d.examId && !(await exec.query.exams.findFirst({ where: eq(exams.id, d.examId), columns: { id: true } }))) throw new DomainError("Choose an exam from the list.");
  return { title: title.slice(0, 160), description: d.description.trim().slice(0, 6000), categoryId: d.categoryId, subjectId: d.subjectId, level: d.level || null, examId: d.examId, coverAssetId: d.coverAssetId, length: d.length.trim().slice(0, 80) };
}
export const detailsOf = (p: Product): ProductDetails => ({ title: p.title, description: p.description, categoryId: p.categoryId, subjectId: p.subjectId, level: p.level, examId: p.examId, coverAssetId: p.coverAssetId, length: p.length });
export const detailColumns = (d: ProductDetails) => ({ ...d, level: d.level as Product["level"] });

export async function logProductEvent(tx: Tx, productId: string, actorId: string | null, from: string | null, to: string, note?: string | null) {
  await tx.insert(productEvents).values({ productId, actorId, fromStatus: from, toStatus: to, note: note || null });
}
/** Staff decisions write to a seller's product even after the seller's plan has changed. */
export const staffEdit = (tx: Tx) => tx.execute(sql`select set_config('app.staff_edit', '1', true)`);

/* ------------------------------------------------------------------ */
/* The seller's side                                                   */
/* ------------------------------------------------------------------ */

export async function createProduct(userId: string, input: ProductInput): Promise<Product> {
  await assertSeller(userId);
  if (!(await rateLimit(`product:create:${userId}`, 20, 86_400))) throw new DomainError("You can start 20 products a day. Please continue tomorrow.");
  const [d, priceNgn] = [await checkDetails({ ...input, coverAssetId: null }, "marketplace"), await checkPrice(input.priceNgn)];
  return db.transaction(async (tx) => {
    const [p] = await tx.insert(products).values({ ...detailColumns(d), priceNgn, delivery: input.delivery ?? "digital", origin: "tutor", sellerId: userId, createdBy: userId }).returning();
    await logProductEvent(tx, p.id, userId, null, "draft");
    await audit({ actorId: userId, actorRole: "tutor", action: "product.create", targetType: "product", targetId: p.id, after: { title: d.title } }, tx);
    return p;
  });
}

/** Save details. On something already on sale they are kept aside until approved; the price changes at once. */
export async function updateProduct(userId: string, id: string, input: ProductInput & { notes?: string }): Promise<{ product: Product; waiting: boolean }> {
  await assertSeller(userId);
  const before = await ownProduct(userId, id);
  const d = await checkDetails({ ...input, coverAssetId: (before.revision ?? before).coverAssetId }, "marketplace");
  const priceNgn = await checkPrice(input.priceNgn);
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(products).where(eq(products.id, id)).for("update");
    if (isLocked(p)) throw new DomainError(p.status === "suspended" ? "This product is suspended. Contact support." : "This is being reviewed. Withdraw it first to make changes.");
    const live = isLive(p);
    const changed = JSON.stringify(d) !== JSON.stringify(detailsOf(p)) || !!input.notes?.trim();
    const [row] = await tx.update(products).set(live
      ? { priceNgn, ...(changed || p.revision ? { revision: { ...d, notes: input.notes?.trim().slice(0, 500) ?? "" }, revisionStatus: "draft" as const } : {}), updatedAt: new Date() }
      : { ...detailColumns(d), priceNgn, status: p.status === "rejected" ? "draft" : p.status, updatedAt: new Date() }).where(eq(products.id, id)).returning();
    if (p.priceNgn !== row.priceNgn) await audit({ actorId: userId, actorRole: "tutor", action: "product.price", targetType: "product", targetId: id, before: { priceNgn: p.priceNgn }, after: { priceNgn: row.priceNgn } }, tx);
    return { product: row, waiting: live && !!row.revision };
  });
}

export async function setCover(userId: string, p: Product, file: File) {
  const { id } = await saveMedia(userId, "cover", file, p.title);
  const old = (p.revision ?? p).coverAssetId;
  if (isLive(p) && p.origin === "tutor") await db.update(products).set({ revision: { ...(p.revision ?? { ...detailsOf(p), notes: "" }), coverAssetId: id }, revisionStatus: "draft", updatedAt: new Date() }).where(eq(products.id, p.id));
  else await db.update(products).set({ coverAssetId: id, updatedAt: new Date() }).where(eq(products.id, p.id));
  if (old && old !== p.coverAssetId) await removeMedia(old).catch(() => undefined);
}

/** Before any change to files: the seller must still be entitled, and the product open for changes. */
export async function assertFilesOpen(userId: string, id: string): Promise<Product> {
  await assertSeller(userId);
  await assertFeature("uploads");
  const p = await ownProduct(userId, id);
  if (isLocked(p)) throw new DomainError("This is being reviewed. Withdraw it first to make changes.");
  return p;
}
export async function markRevision(p: Product) {
  if (isLive(p) && !p.revision && p.origin === "tutor") await db.update(products).set({ revision: { ...detailsOf(p), notes: "" }, revisionStatus: "draft", updatedAt: new Date() }).where(eq(products.id, p.id));
}

export async function submitProduct(userId: string, id: string, rightsConfirmed: boolean) {
  await assertSeller(userId);
  if (!rightsConfirmed) throw new DomainError("Confirm that you have the right to sell this material.");
  const p = await ownProduct(userId, id);
  if (isLocked(p)) throw new DomainError("This is already being reviewed.");
  if (isLive(p) && !p.revision) throw new DomainError("Nothing has changed since it was approved.");
  if (!isLive(p) && !["draft", "rejected"].includes(p.status)) throw new DomainError("This product cannot be submitted.");
  const d = p.revision ?? detailsOf(p);
  if (d.description.length < 40) throw new DomainError("Describe what is inside in a few sentences, so buyers know what they get.");
  const problem = await notReady(p);
  if (problem) throw new DomainError(problem);
  await db.transaction(async (tx) => {
    const set = { rightsStatement: RIGHTS_STATEMENT, rightsConfirmedAt: new Date(), submittedAt: new Date(), reviewNote: null, updatedAt: new Date() };
    await tx.update(products).set(isLive(p) ? { ...set, revisionStatus: "submitted" } : { ...set, status: "submitted" }).where(eq(products.id, id));
    await logProductEvent(tx, id, userId, p.status, "submitted", isLive(p) ? `New version ${nextVersion(p)}` : null);
    await audit({ actorId: userId, actorRole: "tutor", action: "product.submit", targetType: "product", targetId: id, after: { rights: RIGHTS_STATEMENT } }, tx);
  });
}

/** What is still missing before something can go on sale: files for a download, copies and a price for a printed one. */
export async function notReady(p: Product, exec: Tx | typeof db = db): Promise<string | null> {
  if (p.delivery === "digital") return (await listFiles(p.id, nextVersion(p), ["main"], exec)).length ? null : "Upload at least one file for buyers.";
  if (!(await listFiles(p.id, nextVersion(p), ["preview"], exec)).length) return "Add a few sample pages or a photo as the free preview, so buyers and our team can see it.";
  if (toKobo(p.priceNgn) <= 0n) return "Set a price. Printed copies cannot be free.";
  if (!p.stock) return "Say how many copies you have ready to send.";
  if (p.deliveryNote.length < 10) return "Say how you send it and how long it takes.";
  return null;
}

/** Needs no plan: taking work back or off the shelf is always the seller's right. */
export async function withdrawProduct(userId: string, id: string) {
  const p = await ownProduct(userId, id);
  if (p.revisionStatus === "submitted") await db.update(products).set({ revisionStatus: "draft", updatedAt: new Date() }).where(eq(products.id, id));
  else if (p.status === "submitted") await db.transaction(async (tx) => (await tx.update(products).set({ status: "draft", updatedAt: new Date() }).where(eq(products.id, id)), await logProductEvent(tx, id, userId, "submitted", "draft", "Withdrawn by the seller")));
  else throw new DomainError("This is not waiting for review.");
}
export async function setOnSale(userId: string, id: string, on: boolean) {
  if (on) await assertSeller(userId);
  const p = await ownProduct(userId, id);
  if (p.status !== (on ? "approved" : "published")) throw new DomainError(on ? "This product is not approved for sale." : "This product is not on sale.");
  await db.transaction(async (tx) => {
    await tx.update(products).set({ status: on ? "published" : "approved", updatedAt: new Date() }).where(eq(products.id, id));
    await logProductEvent(tx, id, userId, p.status, on ? "published" : "approved", on ? null : "Taken off sale by the seller");
  });
}
export async function discardRevision(userId: string, id: string) {
  const p = await ownProduct(userId, id);
  if (!p.revision || p.revisionStatus === "submitted") throw new DomainError("There are no waiting changes to drop.");
  await staffless(async (tx) => tx.update(products).set({ revision: null, revisionStatus: null, reviewNote: null, updatedAt: new Date() }).where(eq(products.id, id)));
  await discardPendingFiles(p);
}
/** Dropping a revision writes the row back to what is approved, which is allowed without a plan. */
const staffless = (fn: (tx: Tx) => Promise<unknown>) => db.transaction(async (tx) => (await staffEdit(tx), await fn(tx)));

export async function deleteProduct(userId: string, id: string) {
  const p = await ownProduct(userId, id);
  if (isLive(p)) {
    if (p.status === "suspended") throw new DomainError("This product is suspended. Contact support.");
    await db.transaction(async (tx) => (await tx.update(products).set({ status: "archived", updatedAt: new Date() }).where(eq(products.id, id)), await logProductEvent(tx, id, userId, p.status, "archived")));
    return "archived" as const;
  }
  await discardPendingFiles(p);
  await db.delete(products).where(eq(products.id, id));
  await audit({ actorId: userId, actorRole: "tutor", action: "product.delete", targetType: "product", targetId: id, before: { title: p.title } });
  return "deleted" as const;
}

/* ------------------------------------------------------------------ */
/* Staff: review, suspend, remove                                      */
/* ------------------------------------------------------------------ */

/** Puts the next version on the shelf: details, files and a line of history together. */
export async function releaseVersion(tx: Tx, p: Product, by: string, notes: string) {
  const v = nextVersion(p);
  await assertScanned(tx, p.id, v);
  const { notes: revisionNotes, ...details } = p.revision ?? { ...detailsOf(p), notes: "" };
  await tx.update(products).set({ ...detailColumns(details), revision: null, revisionStatus: null, liveVersion: v, status: "published", publishedAt: p.publishedAt ?? new Date(), reviewNote: null, updatedAt: new Date() }).where(eq(products.id, p.id));
  await tx.insert(productVersions).values({ productId: p.id, version: v, notes: notes || revisionNotes, publishedBy: by });
  return v;
}

export async function decideProduct(actor: AdminActor, id: string, approve: boolean, note: string) {
  const role = requirePermission(actor, "marketplace.review");
  if (!approve && note.trim().length < 5) throw new DomainError("Tell the seller what to change.");
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(products).where(and(eq(products.id, id), eq(products.origin, "tutor"))).for("update");
    if (!p || !(p.status === "submitted" || p.revisionStatus === "submitted")) throw new DomainError("This is not waiting for review.");
    if (p.sellerId === actor.id) throw new DomainError("Someone else has to review your own product.");
    const revision = p.revisionStatus === "submitted";
    if (approve && !(await sellerState(p.sellerId!, tx)).canSell) throw new DomainError("The seller's Premium+ plan or verification is no longer active, so this cannot go on sale.");
    await staffEdit(tx);
    await tx.update(products).set({ reviewedBy: actor.id, reviewedAt: new Date() }).where(eq(products.id, id));
    if (approve) {
      // An approved change to something the seller took off sale, or staff suspended, stays off sale.
      const v = await releaseVersion(tx, { ...p, reviewedBy: actor.id }, actor.id, "");
      if (revision && p.status !== "published") await tx.update(products).set({ status: p.status }).where(eq(products.id, id));
      await logProductEvent(tx, id, actor.id, p.status, "published", `Version ${v}`);
    } else {
      await tx.update(products).set({ ...(revision ? { revisionStatus: "rejected" as const } : { status: "rejected" as const }), reviewNote: note.trim().slice(0, 1000) }).where(eq(products.id, id));
      await logProductEvent(tx, id, actor.id, p.status, "rejected", note.trim());
    }
    await audit({ actorId: actor.id, actorRole: role, action: approve ? "product.approve" : "product.reject", targetType: "product", targetId: id, after: { note, revision } }, tx);
    await notify({ userId: p.sellerId!, type: "product.review", title: approve ? "Your product is approved" : "Your product needs changes", body: approve ? `${p.title} is ready for buyers.` : `${p.title}: ${note.trim().slice(0, 300)}`, href: `/tutor/marketplace/${id}`, dedupeKey: `product:${id}:${approve ? "ok" : "no"}:${Date.now()}` }, tx);
  });
}

export async function moderateProduct(actor: AdminActor, id: string, to: "suspended" | "published" | "removed", reason: string) {
  const role = requirePermission(actor, "marketplace.manage");
  if (to !== "published" && reason.trim().length < 5) throw new DomainError("Give the reason. The seller sees it.");
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(products).where(eq(products.id, id)).for("update");
    if (!p || p.status === "removed") throw new DomainError("Product not found.");
    if (to === "suspended" && !["published", "approved"].includes(p.status)) throw new DomainError("Only a product that is approved can be suspended.");
    if (to === "published" && p.status !== "suspended") throw new DomainError("This product is not suspended.");
    await staffEdit(tx);
    await tx.update(products).set({ status: to, reviewNote: to === "published" ? null : reason.trim().slice(0, 1000), updatedAt: new Date() }).where(eq(products.id, id));
    await logProductEvent(tx, id, actor.id, p.status, to, reason.trim());
    await audit({ actorId: actor.id, actorRole: role, action: `product.${to === "published" ? "reinstate" : to === "removed" ? "remove" : "suspend"}`, targetType: "product", targetId: id, before: { status: p.status }, after: { status: to, reason } }, tx);
    if (p.sellerId) await notify({ userId: p.sellerId, type: "product.review", title: to === "published" ? "Your product is back on sale" : to === "removed" ? "Your product was removed" : "Your product is suspended", body: `${p.title}${reason.trim() ? `: ${reason.trim().slice(0, 300)}` : ""}`, href: "/tutor/marketplace", dedupeKey: `product:${id}:${to}:${Date.now()}` }, tx);
  });
}

export async function saveCategory(actor: AdminActor, d: { id: number | null; name: string; scope: "marketplace" | "originals"; sortOrder: number; active: boolean }) {
  const role = requirePermission(actor, "marketplace.manage");
  const name = d.name.trim();
  if (name.length < 3) throw new DomainError("Give the shelf a name.");
  if (d.id) await db.update(productCategories).set({ name, sortOrder: d.sortOrder, active: d.active }).where(eq(productCategories.id, d.id));
  else {
    const slug = `${d.scope === "originals" ? "o-" : ""}${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`.slice(0, 60);
    const [row] = await db.insert(productCategories).values({ slug, name, scope: d.scope, sortOrder: d.sortOrder, active: d.active }).onConflictDoNothing().returning();
    if (!row) throw new DomainError("There is already a shelf with that name.");
  }
  await audit({ actorId: actor.id, actorRole: role, action: "product_category.save", targetType: "product_category", after: d });
}
export const listCategories = (scope?: "marketplace" | "originals", all = false) =>
  db.select().from(productCategories).where(and(scope ? eq(productCategories.scope, scope) : undefined, all ? undefined : eq(productCategories.active, true))).orderBy(asc(productCategories.scope), asc(productCategories.sortOrder), asc(productCategories.name));

/* ------------------------------------------------------------------ */
/* Copyright reports                                                   */
/* ------------------------------------------------------------------ */

export async function reportCopyright(userId: string | null, d: { productId: string; name: string; email: string; work: string; evidence: string }, key: string) {
  if (!(await rateLimit(`copyright:${key}`, 5, 86_400))) throw new DomainError("You have sent several reports today. Please continue tomorrow.");
  if (!(await db.query.products.findFirst({ where: eq(products.id, d.productId), columns: { id: true } }))) throw new DomainError("Product not found.");
  if (d.name.trim().length < 3 || !emailSchema.safeParse(d.email).success) throw new DomainError("Enter your name and email so we can reply.");
  if (d.work.trim().length < 15) throw new DomainError("Say which work is yours and what was copied.");
  await db.insert(copyrightClaims).values({ productId: d.productId, reporterId: userId, reporterName: d.name.trim().slice(0, 120), reporterEmail: d.email.trim().toLowerCase(), work: d.work.trim().slice(0, 3000), evidence: d.evidence.trim().slice(0, 1000) });
}

export async function settleClaim(actor: AdminActor, id: string, uphold: boolean, note: string) {
  const role = requirePermission(actor, "marketplace.manage");
  if (note.trim().length < 5) throw new DomainError("Write down why.");
  const [c] = await db.update(copyrightClaims).set({ status: uphold ? "upheld" : "rejected", note: note.trim().slice(0, 1000), handledBy: actor.id, closedAt: new Date() }).where(and(eq(copyrightClaims.id, id), eq(copyrightClaims.status, "open"))).returning();
  if (!c) throw new DomainError("This report is already settled.");
  await audit({ actorId: actor.id, actorRole: role, action: uphold ? "copyright.uphold" : "copyright.reject", targetType: "copyright_claim", targetId: id, after: { note, productId: c.productId } });
  const p = await db.query.products.findFirst({ where: eq(products.id, c.productId) });
  if (uphold && p && p.status !== "removed") await moderateProduct(actor, c.productId, "removed", `Copyright report upheld. ${note.trim()}`);
}
export const listClaims = (status: "open" | "closed") =>
  db.select({ c: copyrightClaims, title: products.title, productStatus: products.status, seller: users.fullName }).from(copyrightClaims).innerJoin(products, eq(products.id, copyrightClaims.productId)).leftJoin(users, eq(users.id, products.sellerId))
    .where(status === "open" ? eq(copyrightClaims.status, "open") : sql`${copyrightClaims.status} <> 'open'`).orderBy(desc(copyrightClaims.createdAt)).limit(100);

/* ------------------------------------------------------------------ */
/* The shelf                                                           */
/* ------------------------------------------------------------------ */

const rating = sql<string | null>`(select avg(r.rating)::numeric(3,2) from product_reviews r where r.product_id = "products"."id" and r.status = 'published')`;
const ratings = sql<number>`(select count(*)::int from product_reviews r where r.product_id = "products"."id" and r.status = 'published')`;
const sold = sql<number>`(select count(*)::int from product_orders o where o.product_id = "products"."id" and o.status = 'paid')`;
const card = { id: products.id, origin: products.origin, title: products.title, priceNgn: products.priceNgn, length: products.length, delivery: products.delivery, stock: products.stock, level: products.level, coverAssetId: products.coverAssetId, category: productCategories.name, subject: subjects.name, exam: exams.name, seller: users.displayName, sellerId: products.sellerId, publishedAt: products.publishedAt, rating, ratings, sold };
export type ProductCard = Awaited<ReturnType<typeof searchProducts>>["rows"][number];

const shelf = () =>
  db.select(card).from(products).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).leftJoin(subjects, eq(subjects.id, products.subjectId)).leftJoin(exams, eq(exams.id, products.examId)).leftJoin(users, eq(users.id, products.sellerId));

export type ShelfFilter = { origin?: "tutor" | "original"; q?: string; subject?: number; level?: string; exam?: number; category?: number; max?: number; seller?: string; delivery?: "digital" | "physical"; sort?: "new" | "popular" | "rating" | "price"; page?: number };
export async function searchProducts(f: ShelfFilter, size = 24) {
  const page = Math.max(1, f.page ?? 1);
  const q = f.q?.trim().slice(0, 80).replace(/[%_\\]/g, "\\$&");
  const where = and(
    onSale,
    f.origin && eq(products.origin, f.origin),
    q ? or(ilike(products.title, `%${q}%`), ilike(products.description, `%${q}%`), ilike(subjects.name, `%${q}%`)) : undefined,
    f.subject ? eq(products.subjectId, f.subject) : undefined,
    f.level ? sql`${products.level}::text = ${f.level}` : undefined,
    f.exam ? eq(products.examId, f.exam) : undefined,
    f.category ? eq(products.categoryId, f.category) : undefined,
    f.max !== undefined ? sql`${products.priceNgn} <= ${f.max}` : undefined,
    f.seller ? eq(products.sellerId, f.seller) : undefined,
    f.delivery ? eq(products.delivery, f.delivery) : undefined,
  );
  const order: SQL[] = { new: [desc(products.publishedAt)], popular: [sql`${sold} desc`, desc(products.publishedAt)], rating: [sql`${rating} desc nulls last`, sql`${ratings} desc`], price: [asc(products.priceNgn), desc(products.publishedAt)] }[f.sort ?? "new"];
  const [rows, [{ n }]] = await Promise.all([
    shelf().where(where).orderBy(...order).limit(size).offset((page - 1) * size),
    db.select({ n: count() }).from(products).leftJoin(subjects, eq(subjects.id, products.subjectId)).where(where),
  ]);
  return { rows, total: n, page, pageCount: Math.max(1, Math.ceil(n / size)) };
}

export type ViewerLike = { id: string } | null;
/** The public page of a product. Buyers can still open the page of something no longer on sale. */
export async function productPage(id: string, viewer: ViewerLike) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select({ ...card, p: products, open: sql<boolean>`${onSale}` }).from(products).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).leftJoin(subjects, eq(subjects.id, products.subjectId)).leftJoin(exams, eq(exams.id, products.examId)).leftJoin(users, eq(users.id, products.sellerId)).where(eq(products.id, id));
  if (!row) return null;
  const [owned] = viewer ? await db.select({ id: productOrders.id }).from(productOrders).where(and(eq(productOrders.productId, id), eq(productOrders.buyerId, viewer.id), eq(productOrders.status, "paid"))).orderBy(desc(productOrders.paidAt)).limit(1) : [];
  if (!row.open && !owned) return null;
  const [files, reviews, versions, people] = await Promise.all([
    listFiles(id, row.p.liveVersion, ["main", "preview"]),
    db.select({ id: productReviews.id, rating: productReviews.rating, comment: productReviews.comment, at: productReviews.createdAt, by: users.displayName }).from(productReviews).innerJoin(users, eq(users.id, productReviews.buyerId)).where(and(eq(productReviews.productId, id), eq(productReviews.status, "published"))).orderBy(desc(productReviews.createdAt)).limit(30),
    db.select().from(productVersions).where(eq(productVersions.productId, id)).orderBy(desc(productVersions.version)).limit(10),
    row.origin === "original" ? db.select({ name: productContributors.name, role: productContributors.role }).from(productContributors).where(and(eq(productContributors.productId, id), eq(productContributors.credited, true))).orderBy(asc(productContributors.createdAt)) : [],
  ]);
  return { ...row, files: files.filter((f) => f.kind === "main"), previews: files.filter((f) => f.kind === "preview"), reviews, versions, people, orderId: owned?.id ?? null };
}

export async function listOwnProducts(userId: string) {
  return db.select({ p: products, category: productCategories.name, sold, rating, ratings, gross: sql<string>`(select coalesce(sum(o.gross_ngn), 0)::text from product_orders o where o.product_id = "products"."id" and o.status = 'paid')` })
    .from(products).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).where(and(eq(products.sellerId, userId), eq(products.origin, "tutor"), sql`${products.status} <> 'archived'`)).orderBy(desc(products.updatedAt));
}

export async function listForReview() {
  return db.select({ p: products, seller: users.fullName, category: productCategories.name, warnings: sql<number>`(select count(*)::int from product_files f where f.product_id = "products"."id" and f.added_in > "products"."live_version" and jsonb_array_length(f.warnings) > 0)` })
    .from(products).innerJoin(users, eq(users.id, products.sellerId)).innerJoin(productCategories, eq(productCategories.id, products.categoryId))
    .where(and(eq(products.origin, "tutor"), or(eq(products.status, "submitted"), eq(products.revisionStatus, "submitted")))).orderBy(asc(products.submittedAt));
}
export async function adminProducts(f: { q?: string; status?: string; origin?: string; page?: number }, size = 25) {
  const page = Math.max(1, f.page ?? 1);
  const where = and(f.origin ? eq(products.origin, f.origin as "tutor") : undefined, f.status ? sql`${products.status}::text = ${f.status}` : undefined, f.q ? or(ilike(products.title, `%${f.q}%`), ilike(users.fullName, `%${f.q}%`), ilike(users.email, `%${f.q}%`)) : undefined);
  const [rows, [{ n }]] = await Promise.all([
    db.select({ p: products, seller: users.fullName, category: productCategories.name, sold, rating }).from(products).leftJoin(users, eq(users.id, products.sellerId)).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).where(where).orderBy(desc(products.updatedAt)).limit(size).offset((page - 1) * size),
    db.select({ n: count() }).from(products).leftJoin(users, eq(users.id, products.sellerId)).where(where),
  ]);
  return { rows, total: n, page, pageCount: Math.max(1, Math.ceil(n / size)) };
}
export async function staffProduct(id: string) {
  const [row] = await db.select({ p: products, seller: users.fullName, sellerEmail: users.email, category: productCategories.name, subject: subjects.name, exam: exams.name, sold, rating, ratings }).from(products).leftJoin(users, eq(users.id, products.sellerId)).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).leftJoin(subjects, eq(subjects.id, products.subjectId)).leftJoin(exams, eq(exams.id, products.examId)).where(eq(products.id, id));
  if (!row) return null;
  const [files, events] = await Promise.all([listFiles(id, row.p.liveVersion + 1), productHistory(id)]);
  return { ...row, files, events };
}
export const productHistory = (id: string) =>
  db.select({ e: productEvents, by: users.fullName }).from(productEvents).leftJoin(users, eq(users.id, productEvents.actorId)).where(eq(productEvents.productId, id)).orderBy(desc(productEvents.createdAt)).limit(50);

/** Can this file be shown to this person outside the library: previews to everyone, all files to the owner and to reviewers. */
export async function openableFile(fileId: string, viewer: { id: string; permissions?: Set<string>; adminRole?: string | null } | null) {
  const [row] = await db.select({ file: productFiles, p: products, open: sql<boolean>`${onSale}` }).from(productFiles).innerJoin(products, eq(products.id, productFiles.productId)).where(eq(productFiles.id, fileId));
  if (!row) return null;
  const { file: f, p } = row;
  if (f.kind === "preview" && row.open && f.addedIn <= p.liveVersion && (f.removedIn === null || f.removedIn > p.liveVersion)) return f;
  if (!viewer) return null;
  if (p.origin === "tutor") return p.sellerId === viewer.id || viewer.permissions?.has("marketplace.review") || viewer.permissions?.has("marketplace.manage") ? f : null;
  const { canOpenWork } = await import("./originals");
  return (await canOpenWork(viewer as AdminActor, p, f.kind)) ? f : null;
}

