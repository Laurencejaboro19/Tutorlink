import "server-only";
import { and, asc, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { productCategories, productContributors, productFiles, productReviews, products, publishingStaff, PUBLISHING_ROLES, subjects, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { effectivePermissions, type Permission } from "@/lib/permissions";
import { notify } from "@/lib/notify";
import { DomainError } from "@/lib/result";
import type { AdminActor } from "./admin";
import { inVersion, listFiles, nextVersion } from "./product-files";
import { checkDetails, checkPrice, detailColumns, detailsOf, logProductEvent, notReady, productHistory, releaseVersion, type Product, type ProductInput, type ProductStatus } from "./products";

/**
 * TutorLink Originals: what the platform itself publishes, under its own imprint.
 *
 *   draft → in development → submitted → editorial review → academic review → approved → published ⇄ archived
 *                                   ↖──────── sent back (needs changes) ────────┘
 *
 * Two kinds of people work here. Publishing staff (authors, content developers, editors,
 * academic reviewers) see only this workspace. Admins act through the originals.* permissions.
 * Nobody reviews their own work, except the Super Admin while the team is still one person.
 * Nothing is published until the rights are on record; paying for a commission does not by
 * itself make the work ours (guarded again by the database, tl_guard_product).
 */
export type PublishingRole = (typeof PUBLISHING_ROLES)[number];
export const PUBLISHING_LABEL: Record<PublishingRole, string> = { author: "Author", content_developer: "Content developer", editor: "Editor", academic_reviewer: "Academic reviewer" };
export const RIGHTS_BASIS = { owned: "Made by our own staff", licensed: "Licensed from its owner", commissioned: "Commissioned from someone else" } as const;
export type RightsBasis = keyof typeof RIGHTS_BASIS;

export type Capabilities = { any: boolean; manage: boolean; write: boolean; editorial: boolean; academic: boolean; rights: boolean; publish: boolean; reports: boolean; all: boolean; roles: PublishingRole[]; isSuper: boolean };
export async function capabilities(actor: AdminActor): Promise<Capabilities> {
  const roles = (await db.select({ role: publishingStaff.role }).from(publishingStaff).where(eq(publishingStaff.userId, actor.id))).map((r) => r.role);
  const perms = actor.permissions ?? effectivePermissions(actor.adminRole);
  const p = (x: Permission) => !!actor.adminRole && perms.has(x);
  const c = { manage: p("originals.manage"), editorial: p("originals.editorial") || roles.includes("editor"), academic: p("originals.academic") || roles.includes("academic_reviewer"), rights: p("originals.rights"), publish: p("originals.publish"), reports: p("originals.reports") };
  const write = c.manage || roles.includes("author") || roles.includes("content_developer");
  return { ...c, write, all: c.manage || c.editorial || c.academic || c.rights || c.publish, any: write || Object.values(c).some(Boolean), roles, isSuper: actor.adminRole === "super" };
}
const need = (ok: boolean, message = "You do not have permission to do that.") => {
  if (!ok) throw new DomainError(message, "forbidden");
};

const isMine = async (userId: string, p: Product, exec: Tx | typeof db = db) =>
  p.createdBy === userId || !!(await exec.select({ id: productContributors.id }).from(productContributors).where(and(eq(productContributors.productId, p.id), eq(productContributors.userId, userId), inArray(productContributors.role, ["author", "content_developer"]))).limit(1)).length;

const WRITING: ProductStatus[] = ["draft", "in_development", "rejected"];
/** Writers change their own work while it is with them; editors during their review; managers at any time before archiving. */
export async function canEditWork(actor: AdminActor, p: Product, c?: Capabilities): Promise<boolean> {
  c ??= await capabilities(actor);
  if (p.status === "archived" || p.status === "removed") return false;
  if (c.manage) return true;
  if (c.editorial && p.status === "editorial_review") return true;
  return c.write && WRITING.includes(p.status) && (await isMine(actor.id, p));
}
export async function canOpenWork(actor: AdminActor, p: Product, kind?: string): Promise<boolean> {
  const c = await capabilities(actor);
  if (kind === "rights") return c.rights || c.manage;
  return c.all || (c.write && (await isMine(actor.id, p)));
}

async function work(id: string, exec: Tx | typeof db = db, lock = false): Promise<Product> {
  const q = exec.select().from(products).where(and(eq(products.id, id), eq(products.origin, "original")));
  const [p] = /^[0-9a-f-]{36}$/i.test(id) ? await (lock ? q.for("update") : q) : [];
  if (!p) throw new DomainError("This work was not found.");
  return p;
}
const log = (actor: AdminActor, action: string, id: string, after?: unknown, tx?: Tx) => audit({ actorId: actor.id, actorRole: actor.adminRole ?? "publishing", action, targetType: "product", targetId: id, after }, tx);

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

export async function saveWork(actor: AdminActor, id: string | null, input: ProductInput): Promise<Product> {
  const c = await capabilities(actor);
  const priceNgn = await checkPrice(input.priceNgn);
  if (!id) {
    need(c.write);
    const d = await checkDetails({ ...input, coverAssetId: null }, "originals");
    return db.transaction(async (tx) => {
      const [p] = await tx.insert(products).values({ ...detailColumns(d), priceNgn, delivery: input.delivery ?? "digital", origin: "original", createdBy: actor.id }).returning();
      const [me] = await tx.select({ name: users.fullName }).from(users).where(eq(users.id, actor.id));
      if (c.roles.includes("author") || c.roles.includes("content_developer")) await tx.insert(productContributors).values({ productId: p.id, userId: actor.id, name: me.name, role: c.roles.includes("author") ? "author" : "content_developer" });
      await logProductEvent(tx, p.id, actor.id, null, "draft");
      await log(actor, "original.create", p.id, { title: d.title }, tx);
      return p;
    });
  }
  const p = await work(id);
  need(await canEditWork(actor, p, c), "This work is not open for you to change right now.");
  const d = await checkDetails({ ...input, coverAssetId: p.coverAssetId }, "originals");
  const [row] = await db.update(products).set({ ...detailColumns(d), priceNgn: c.manage || !p.liveVersion ? priceNgn : p.priceNgn, updatedAt: new Date() }).where(eq(products.id, id)).returning();
  if (p.liveVersion) await log(actor, "original.edit", id, { before: { ...detailsOf(p), priceNgn: p.priceNgn }, after: { ...d, priceNgn: row.priceNgn } });
  return row;
}

export async function workForFiles(actor: AdminActor, id: string, kind: "main" | "preview" | "rights"): Promise<Product> {
  const p = await work(id);
  const c = await capabilities(actor);
  need(kind === "rights" ? c.rights : await canEditWork(actor, p, c), "This work is not open for you to change right now.");
  return p;
}

/* ------------------------------------------------------------------ */
/* Moving through review                                               */
/* ------------------------------------------------------------------ */

export type Move = { to: ProductStatus; label: string; note?: boolean };
/** The next steps this person may take on this work, in the order to show them. */
export async function movesFor(actor: AdminActor, p: Product, c?: Capabilities): Promise<Move[]> {
  c ??= await capabilities(actor);
  const writer = c.manage || (c.write && (await isMine(actor.id, p)));
  const own = !c.isSuper && (await isMine(actor.id, p));
  const m: Move[] = [];
  if (writer && ["draft", "rejected"].includes(p.status)) m.push({ to: "in_development", label: "Start development" });
  if (writer && WRITING.includes(p.status)) m.push({ to: "submitted", label: "Submit for review" });
  if (c.editorial && p.status === "submitted") m.push({ to: "editorial_review", label: "Start editorial review" });
  if (c.editorial && !own && p.status === "editorial_review") m.push({ to: "academic_review", label: "Pass to academic review" });
  if (c.academic && !own && p.status === "academic_review") m.push({ to: "approved", label: "Approve" });
  if ((c.editorial && ["submitted", "editorial_review"].includes(p.status)) || (c.academic && p.status === "academic_review") || (c.manage && p.status === "approved" && !p.liveVersion)) m.push({ to: "rejected", label: "Send back", note: true });
  if (c.publish && p.status === "approved") m.push({ to: "published", label: p.liveVersion ? "Put back on sale" : "Publish" });
  if (c.publish && p.status === "published") m.push({ to: "approved", label: "Unpublish" });
  if (c.publish && ["approved", "published", "draft", "in_development", "rejected"].includes(p.status)) m.push({ to: "archived", label: "Archive" });
  if (c.publish && p.status === "archived") m.push({ to: p.liveVersion ? "approved" : "draft", label: "Take out of the archive" });
  return m;
}

export function rightsProblem(p: Product, hasDocument: boolean): string | null {
  if (!p.rightsBasis) return "Record on what basis we may sell this work.";
  if (p.rightsBasis !== "owned" && !p.rightsHolder) return "Name who gave us the rights.";
  if (p.rightsBasis !== "owned" && !hasDocument) return p.rightsBasis === "licensed" ? "Upload the licence agreement." : "Upload the signed agreement with the person who made it.";
  if (p.rightsBasis === "commissioned" && !p.rightsTransferred) return "Paying for this work does not make it ours. Record the signed transfer of rights, or a licence, first.";
  if (p.rightsExpiresOn && p.rightsExpiresOn < new Date().toISOString().slice(0, 10)) return "The licence has run out.";
  return null;
}

export async function moveWork(actor: AdminActor, id: string, to: ProductStatus, note: string) {
  await db.transaction(async (tx) => {
    const p = await work(id, tx, true);
    const move = (await movesFor(actor, p)).find((m) => m.to === to);
    if (!move) throw new DomainError("That step is not open to you on this work.");
    if (move.note && note.trim().length < 5) throw new DomainError("Say what should change.");
    const files = await listFiles(id, nextVersion(p), undefined, tx);
    if (to === "submitted" || (to === "published" && !p.liveVersion)) {
      if (p.description.length < 40) throw new DomainError("Describe the work in a few sentences first.");
      const missing = await notReady(p, tx);
      if (missing) throw new DomainError(missing);
    }
    if (to === "published") {
      const bad = rightsProblem(p, files.some((f) => f.kind === "rights"));
      if (bad) throw new DomainError(bad);
    }
    if (to === "published" && !p.liveVersion) await releaseVersion(tx, p, actor.id, "First edition");
    else await tx.update(products).set({ status: to, ...(to === "submitted" ? { submittedAt: new Date(), reviewNote: null } : {}), ...(to === "approved" && p.status === "academic_review" ? { reviewedBy: actor.id, reviewedAt: new Date() } : {}), ...(to === "rejected" ? { reviewNote: note.trim().slice(0, 1000) } : {}), updatedAt: new Date() }).where(eq(products.id, id));
    await logProductEvent(tx, id, actor.id, p.status, to, note.trim());
    await log(actor, `original.${to}`, id, { from: p.status, note }, tx);
    if (p.createdBy !== actor.id && ["rejected", "approved", "published"].includes(to)) await notify({ userId: p.createdBy, type: "product.review", title: to === "rejected" ? "Your work was sent back" : to === "approved" ? "Your work is approved" : "Your work is published", body: `${p.title}${to === "rejected" ? `: ${note.trim().slice(0, 300)}` : ""}`, href: `/publishing/${id}`, dedupeKey: `original:${id}:${to}:${Date.now()}` }, tx);
  });
}

/** A new edition of something already published. Buyers of earlier editions get it too. */
export async function releaseEdition(actor: AdminActor, id: string, notes: string, checked: boolean) {
  const c = await capabilities(actor);
  need(c.publish);
  if (!checked) throw new DomainError("Confirm that the new files went through academic review.");
  if (notes.trim().length < 5) throw new DomainError("Say what is new. Buyers see it.");
  await db.transaction(async (tx) => {
    const p = await work(id, tx, true);
    if (p.status !== "published") throw new DomainError("Only a published work can get a new edition.");
    const next = nextVersion(p);
    const [{ n }] = await tx.select({ n: count() }).from(productFiles).where(and(eq(productFiles.productId, id), or(eq(productFiles.addedIn, next), eq(productFiles.removedIn, next))));
    if (!n) throw new DomainError("Nothing has changed since the last edition.");
    if (p.delivery === "digital" && !(await listFiles(id, next, ["main"], tx)).length) throw new DomainError("The new edition has no files.");
    await tx.update(products).set({ reviewedBy: actor.id, reviewedAt: new Date() }).where(eq(products.id, id));
    await releaseVersion(tx, p, actor.id, notes.trim().slice(0, 500));
    await logProductEvent(tx, id, actor.id, p.status, "published", `Edition ${next}: ${notes.trim()}`);
    await log(actor, "original.edition", id, { version: next, notes }, tx);
  });
}

/* ------------------------------------------------------------------ */
/* Rights and people                                                   */
/* ------------------------------------------------------------------ */

export async function saveRights(actor: AdminActor, id: string, d: { basis: RightsBasis; holder: string; note: string; transferred: boolean; expiresOn: string | null }) {
  need((await capabilities(actor)).rights);
  const p = await work(id);
  const docs = await listFiles(id, nextVersion(p), ["rights"]);
  if (d.basis === "commissioned" && d.transferred && !docs.length) throw new DomainError("Upload the signed agreement before recording that the rights were transferred.");
  if (d.basis !== "owned" && d.holder.trim().length < 3) throw new DomainError("Name who gave us the rights.");
  const set = { rightsBasis: d.basis, rightsHolder: d.holder.trim() || null, rightsNote: d.note.trim().slice(0, 3000) || null, rightsTransferred: d.basis === "commissioned" ? d.transferred : null, rightsExpiresOn: d.basis === "owned" ? null : d.expiresOn, updatedAt: new Date() };
  // Taking away the ground a published work stands on takes it off sale in the same step.
  const bad = rightsProblem({ ...p, ...set }, docs.length > 0);
  await db.transaction(async (tx) => {
    await tx.update(products).set({ ...set, ...(bad && p.status === "published" ? { status: "approved" as const } : {}) }).where(eq(products.id, id));
    if (bad && p.status === "published") await logProductEvent(tx, id, actor.id, "published", "approved", `Off sale: ${bad}`);
    await log(actor, "original.rights", id, set, tx);
  });
  return bad;
}

export async function addContributor(actor: AdminActor, id: string, d: { name: string; email: string; role: PublishingRole; credited: boolean; terms: string }) {
  const c = await capabilities(actor);
  need(c.manage || c.rights);
  await work(id);
  const u = d.email.trim() ? await db.query.users.findFirst({ where: eq(users.email, d.email.trim().toLowerCase()), columns: { id: true, fullName: true } }) : null;
  if (d.email.trim() && !u) throw new DomainError("No account uses that email. Leave it empty to add someone without an account.");
  const name = d.name.trim() || u?.fullName;
  if (!name || name.length < 3) throw new DomainError("Enter their name.");
  await db.insert(productContributors).values({ productId: id, userId: u?.id ?? null, name: name.slice(0, 120), role: d.role, credited: d.credited, terms: d.terms.trim().slice(0, 1000) });
  await log(actor, "original.contributor", id, { name, role: d.role });
}
export async function removeContributor(actor: AdminActor, productId: string, contributorId: string) {
  const c = await capabilities(actor);
  need(c.manage || c.rights);
  await db.delete(productContributors).where(and(eq(productContributors.id, contributorId), eq(productContributors.productId, productId)));
  await log(actor, "original.contributor_removed", productId, { contributorId });
}

export async function setPublishingRole(actor: AdminActor, email: string, role: PublishingRole, on: boolean) {
  need((await capabilities(actor)).manage);
  if (!PUBLISHING_ROLES.includes(role)) throw new DomainError("Choose a role.");
  const u = await db.query.users.findFirst({ where: and(eq(users.email, email.trim().toLowerCase()), eq(users.status, "active")), columns: { id: true } });
  if (!u) throw new DomainError("No active account uses that email.");
  if (on) await db.insert(publishingStaff).values({ userId: u.id, role, addedBy: actor.id }).onConflictDoNothing();
  else await db.delete(publishingStaff).where(and(eq(publishingStaff.userId, u.id), eq(publishingStaff.role, role)));
  await audit({ actorId: actor.id, actorRole: actor.adminRole, action: on ? "publishing.role_added" : "publishing.role_removed", targetType: "user", targetId: u.id, after: { role } });
  if (on) await notify({ userId: u.id, type: "account.admin", title: `You are now ${role === "author" || role === "editor" || role === "academic_reviewer" ? "an" : "a"} ${PUBLISHING_LABEL[role].toLowerCase()} for TutorLink Originals`, body: "Open the publishing workspace to begin.", href: "/publishing", dedupeKey: `publishing:${u.id}:${role}:${Date.now()}` });
}
export const listPublishingStaff = () =>
  db.select({ userId: users.id, name: users.fullName, email: users.email, roles: sql<PublishingRole[]>`array_agg(${publishingStaff.role} order by ${publishingStaff.role})` }).from(publishingStaff).innerJoin(users, eq(users.id, publishingStaff.userId)).groupBy(users.id).orderBy(asc(users.fullName));

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

export async function listWorks(actor: AdminActor, status?: string) {
  const c = await capabilities(actor);
  need(c.any);
  const mine = or(eq(products.createdBy, actor.id), sql`exists (select 1 from product_contributors pc where pc.product_id = "products"."id" and pc.user_id = ${actor.id})`);
  return db.select({ p: products, category: productCategories.name, subject: subjects.name, by: users.fullName, sold: sql<number>`(select count(*)::int from product_orders o where o.product_id = "products"."id" and o.status = 'paid')` })
    .from(products).innerJoin(productCategories, eq(productCategories.id, products.categoryId)).leftJoin(subjects, eq(subjects.id, products.subjectId)).leftJoin(users, eq(users.id, products.createdBy))
    .where(and(eq(products.origin, "original"), c.all ? undefined : mine, status ? sql`${products.status}::text = ${status}` : sql`${products.status} <> 'archived'`)).orderBy(desc(products.updatedAt)).limit(300);
}

export async function openWork(actor: AdminActor, id: string) {
  const p = await work(id).catch(() => null);
  if (!p || !(await canOpenWork(actor, p))) return null;
  const c = await capabilities(actor);
  const files = await listFiles(id, nextVersion(p), c.rights || c.manage ? undefined : ["main", "preview"]);
  const [people, events, moves, edit] = await Promise.all([db.select().from(productContributors).where(eq(productContributors.productId, id)).orderBy(asc(productContributors.createdAt)), productHistory(id), movesFor(actor, p, c), canEditWork(actor, p, c)]);
  const hasRights = (await db.$count(productFiles, and(eq(productFiles.productId, id), eq(productFiles.kind, "rights"), inVersion(nextVersion(p))))) > 0;
  return { p, c, files, people, events, moves, edit, rightsProblem: rightsProblem(p, hasRights) };
}

export async function originalsOverview() {
  const [byStatus, [r]] = await Promise.all([
    db.select({ status: products.status, n: count() }).from(products).where(eq(products.origin, "original")).groupBy(products.status),
    db.select({ rating: sql<string | null>`avg(${productReviews.rating})::numeric(3,2)`, n: count() }).from(productReviews).innerJoin(products, eq(products.id, productReviews.productId)).where(and(eq(products.origin, "original"), eq(productReviews.status, "published"))),
  ]);
  return { byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s.n])) as Partial<Record<ProductStatus, number>>, rating: r.rating, ratings: r.n };
}
export const ratingsOf = (origin: "original" | "tutor") =>
  db.select({ id: products.id, title: products.title, rating: sql<string>`avg(${productReviews.rating})::numeric(3,2)`, n: count(), refunded: sql<number>`(select count(*)::int from product_orders o where o.product_id = "products"."id" and o.status = 'refunded')` }).from(productReviews).innerJoin(products, eq(products.id, productReviews.productId)).where(and(eq(products.origin, origin), eq(productReviews.status, "published"))).groupBy(products.id).orderBy(desc(count())).limit(20);
