import "server-only";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, courseCategories, packages, subjects, tutorSubjects } from "@/db/schema";
import { audit } from "@/lib/audit";
import { DomainError } from "@/lib/result";
import { requirePermission, type AdminActor } from "./admin";

/**
 * Database-driven course catalogue: domains → categories → courses. Admins with
 * `courses.manage` change it here; tutor profiles, package forms, search filters and
 * the public /courses page all read it, so changes show everywhere without a deploy.
 */

export type CategoryNode = typeof courseCategories.$inferSelect & { children: CategoryNode[]; courses: CourseRow[] };
export type CourseRow = typeof subjects.$inferSelect & { tutors: number; packages: number; bookings: number };

const LEVELS = ["primary", "junior_secondary", "senior_secondary", "tertiary", "adult", "postgraduate", "professional"] as const;
type Level = (typeof LEVELS)[number];

function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

async function uniqueSlug(table: "subjects" | "course_categories", base: string) {
  const root = slugify(base) || "item";
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? root : `${root}-${i + 1}`;
    const hit = table === "subjects" ? await db.query.subjects.findFirst({ where: eq(subjects.slug, slug) }) : await db.query.courseCategories.findFirst({ where: eq(courseCategories.slug, slug) });
    if (!hit) return slug;
  }
  throw new DomainError("Could not create a unique name; try a different one.");
}

/** The whole tree with usage counts (admin view includes archived items). */
export async function catalogueTree(opts: { includeArchived?: boolean } = {}) {
  const [cats, courses, tutorCounts, packageCounts, bookingCounts] = await Promise.all([
    db.select().from(courseCategories).orderBy(asc(courseCategories.sortOrder), asc(courseCategories.name)),
    db.select().from(subjects).orderBy(asc(subjects.sortOrder), asc(subjects.name)),
    db.select({ id: tutorSubjects.subjectId, n: count() }).from(tutorSubjects).groupBy(tutorSubjects.subjectId),
    db.select({ id: packages.subjectId, n: count() }).from(packages).where(eq(packages.status, "published")).groupBy(packages.subjectId),
    db
      .select({ id: packages.subjectId, n: count() })
      .from(bookings)
      .innerJoin(packages, eq(packages.id, bookings.packageId))
      .where(sql`${bookings.status} in ('confirmed','completed')`)
      .groupBy(packages.subjectId),
  ]);
  const tc = new Map(tutorCounts.map((r) => [r.id, r.n]));
  const pc = new Map(packageCounts.map((r) => [r.id, r.n]));
  const bc = new Map(bookingCounts.map((r) => [r.id, r.n]));
  const nodes = new Map<number, CategoryNode>();
  for (const c of cats) if (opts.includeArchived || c.active) nodes.set(c.id, { ...c, children: [], courses: [] });
  const roots: CategoryNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.parentId ? nodes.get(n.parentId) : undefined;
    if (parent) parent.children.push(n);
    else if (!n.parentId) roots.push(n);
  }
  const uncategorised: CourseRow[] = [];
  for (const s of courses) {
    if (!opts.includeArchived && !s.active) continue;
    const row: CourseRow = { ...s, tutors: tc.get(s.id) ?? 0, packages: pc.get(s.id) ?? 0, bookings: bc.get(s.id) ?? 0 };
    const node = s.categoryId ? nodes.get(s.categoryId) : undefined;
    if (node) node.courses.push(row);
    else uncategorised.push(row);
  }
  return { roots, uncategorised };
}

export async function coursePopularity(limit = 15) {
  // Correlated subqueries name the outer row explicitly: drizzle prints a bare "id" here.
  const tutors = sql<number>`(select count(*)::int from tutor_subjects ts where ts.subject_id = "subjects"."id")`;
  const booked = sql<number>`(select count(*)::int from bookings b join packages p on p.id = b.package_id where p.subject_id = "subjects"."id" and b.status in ('confirmed','completed'))`;
  return db.select({ id: subjects.id, name: subjects.name, tutors, bookings: booked }).from(subjects).where(eq(subjects.active, true)).orderBy(sql`4 desc, 3 desc, 2`).limit(limit);
}

/* ---------------- admin mutations ---------------- */

async function categoryLabel(categoryId: number | null) {
  if (!categoryId) return "Other";
  const c = await db.query.courseCategories.findFirst({ where: eq(courseCategories.id, categoryId) });
  if (!c) throw new DomainError("Category not found.");
  return c.name;
}

export async function createCategory(actor: AdminActor, input: { name: string; parentId: number | null; description?: string; icon?: string }) {
  const role = requirePermission(actor, "courses.manage");
  const name = input.name.trim();
  if (name.length < 2) throw new DomainError("Give the category a name.");
  if (input.parentId) {
    const p = await db.query.courseCategories.findFirst({ where: eq(courseCategories.id, input.parentId) });
    if (!p) throw new DomainError("Parent not found.");
    if (p.parentId) {
      const gp = await db.query.courseCategories.findFirst({ where: eq(courseCategories.id, p.parentId) });
      if (gp?.parentId) throw new DomainError("Categories can be at most three levels deep.");
    }
  }
  const slug = await uniqueSlug("course_categories", name);
  const [row] = await db.insert(courseCategories).values({ name, slug, parentId: input.parentId, description: input.description?.trim() || null, icon: input.icon?.trim() || null }).returning();
  await audit({ actorId: actor.id, actorRole: role, action: "catalogue.category_created", targetType: "course_category", targetId: String(row.id), after: row });
  return row;
}

export async function updateCategory(actor: AdminActor, id: number, patch: { name?: string; description?: string; icon?: string; active?: boolean; sortOrder?: number; parentId?: number | null }) {
  const role = requirePermission(actor, "courses.manage");
  const before = await db.query.courseCategories.findFirst({ where: eq(courseCategories.id, id) });
  if (!before) throw new DomainError("Category not found.");
  if (patch.parentId === id) throw new DomainError("A category cannot be inside itself.");
  const [after] = await db
    .update(courseCategories)
    .set({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.description !== undefined ? { description: patch.description.trim() || null } : {}),
      ...(patch.icon !== undefined ? { icon: patch.icon.trim() || null } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
      ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
      ...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
    })
    .where(eq(courseCategories.id, id))
    .returning();
  if (patch.name && patch.name.trim() !== before.name) await db.update(subjects).set({ category: patch.name.trim() }).where(eq(subjects.categoryId, id));
  await audit({ actorId: actor.id, actorRole: role, action: "catalogue.category_updated", targetType: "course_category", targetId: String(id), before, after });
  return after;
}

export type CourseInput = { name: string; categoryId: number | null; description?: string; icon?: string; tags?: string[]; levels?: string[]; prerequisites?: string; featured?: boolean };

function cleanLevels(levels: string[] | undefined): Level[] {
  return (levels ?? []).filter((l): l is Level => (LEVELS as readonly string[]).includes(l));
}

export async function createCourse(actor: AdminActor, input: CourseInput) {
  const role = requirePermission(actor, "courses.manage");
  const name = input.name.trim();
  if (name.length < 2) throw new DomainError("Give the course a name.");
  const dup = await db.query.subjects.findFirst({ where: and(sql`lower(${subjects.name}) = ${name.toLowerCase()}`, eq(subjects.categoryId, input.categoryId ?? -1)) });
  if (dup) throw new DomainError("A course with that name already exists in this category.");
  const slug = await uniqueSlug("subjects", name);
  const [row] = await db
    .insert(subjects)
    .values({
      slug,
      name,
      category: await categoryLabel(input.categoryId),
      categoryId: input.categoryId,
      description: input.description?.trim() || null,
      icon: input.icon?.trim() || null,
      tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12),
      levels: cleanLevels(input.levels),
      prerequisites: input.prerequisites?.trim() || null,
      featured: Boolean(input.featured),
    })
    .returning();
  await audit({ actorId: actor.id, actorRole: role, action: "catalogue.course_created", targetType: "course", targetId: String(row.id), after: row });
  return row;
}

export async function updateCourse(actor: AdminActor, id: number, input: Partial<CourseInput> & { active?: boolean; sortOrder?: number }) {
  const role = requirePermission(actor, "courses.manage");
  const before = await db.query.subjects.findFirst({ where: eq(subjects.id, id) });
  if (!before) throw new DomainError("Course not found.");
  const patch: Partial<typeof subjects.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) {
    if (input.name.trim().length < 2) throw new DomainError("Give the course a name.");
    patch.name = input.name.trim();
  }
  if (input.categoryId !== undefined) {
    patch.categoryId = input.categoryId;
    patch.category = await categoryLabel(input.categoryId);
  }
  if (input.description !== undefined) patch.description = input.description.trim() || null;
  if (input.icon !== undefined) patch.icon = input.icon.trim() || null;
  if (input.tags !== undefined) patch.tags = input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12);
  if (input.levels !== undefined) patch.levels = cleanLevels(input.levels);
  if (input.prerequisites !== undefined) patch.prerequisites = input.prerequisites.trim() || null;
  if (input.featured !== undefined) patch.featured = input.featured;
  if (input.active !== undefined) patch.active = input.active;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  const [after] = await db.update(subjects).set(patch).where(eq(subjects.id, id)).returning();
  const action = input.active === false ? "catalogue.course_archived" : input.active === true && !before.active ? "catalogue.course_restored" : "catalogue.course_updated";
  await audit({ actorId: actor.id, actorRole: role, action, targetType: "course", targetId: String(id), before, after });
  return after;
}

/** Hard delete only when nothing refers to the course; otherwise archive it instead. */
export async function deleteCourse(actor: AdminActor, id: number) {
  const role = requirePermission(actor, "courses.manage");
  const before = await db.query.subjects.findFirst({ where: eq(subjects.id, id) });
  if (!before) throw new DomainError("Course not found.");
  const [[t], [p]] = await Promise.all([db.select({ n: count() }).from(tutorSubjects).where(eq(tutorSubjects.subjectId, id)), db.select({ n: count() }).from(packages).where(eq(packages.subjectId, id))]);
  const refs = await db.execute(sql`select (select count(*) from challenges where subject_id = ${id})::int as challenges`);
  const challenges = Number((refs.rows[0] as { challenges: number })?.challenges ?? 0);
  if (t.n + p.n + challenges > 0) throw new DomainError(`This course is in use (${t.n} tutors, ${p.n} packages, ${challenges} challenges). Archive it instead so history stays intact.`);
  await db.delete(subjects).where(eq(subjects.id, id));
  await audit({ actorId: actor.id, actorRole: role, action: "catalogue.course_deleted", targetType: "course", targetId: String(id), before });
}

export async function uncategorisedCount() {
  const [{ n }] = await db.select({ n: count() }).from(subjects).where(isNull(subjects.categoryId));
  return n;
}
