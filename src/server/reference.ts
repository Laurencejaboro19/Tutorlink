import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cache } from "react";
import { db } from "@/db";
import { cities, courseCategories, educationLevels, exams, lgas, states, subjects } from "@/db/schema";

export const listStates = cache(async () => db.select({ id: states.id, name: states.name }).from(states).orderBy(asc(states.name)));
/**
 * Active courses for every picker and filter, labelled "Domain › Category" (e.g.
 * "Academia › Sciences") and ordered like the admin-managed catalogue tree.
 */
export const listSubjects = cache(async () => {
  const parent = alias(courseCategories, "parent_category");
  const rows = await db
    .select({ subject: subjects, cat: courseCategories, parent })
    .from(subjects)
    .leftJoin(courseCategories, eq(courseCategories.id, subjects.categoryId))
    .leftJoin(parent, eq(parent.id, courseCategories.parentId))
    .where(eq(subjects.active, true))
    .orderBy(asc(sql`coalesce(${parent.sortOrder}, ${courseCategories.sortOrder}, 99)`), asc(sql`coalesce(${courseCategories.sortOrder}, 99)`), asc(subjects.sortOrder), asc(subjects.name));
  return rows.map(({ subject, cat, parent: p }) => ({ ...subject, category: cat ? (p ? `${p.name} › ${cat.name}` : cat.name) : subject.category }));
});

export const listEducationLevels = cache(async () => db.select().from(educationLevels).where(eq(educationLevels.active, true)).orderBy(asc(educationLevels.sortOrder)));
export const listExams = cache(async () => db.select().from(exams).where(eq(exams.active, true)).orderBy(asc(exams.id)));

export const LEVELS = [
  { value: "primary", label: "Primary" },
  { value: "junior_secondary", label: "Junior secondary (JSS)" },
  { value: "senior_secondary", label: "Senior secondary (SSS)" },
  { value: "tertiary", label: "University / Polytechnic" },
  { value: "postgraduate", label: "Postgraduate" },
  { value: "adult", label: "Adult learners" },
  { value: "professional", label: "Professional" },
] as const;

export function levelLabel(v: string) {
  return LEVELS.find((l) => l.value === v)?.label ?? v;
}

export async function locationLabel(ids: { stateId?: number | null; lgaId?: number | null; cityId?: number | null }) {
  const parts: string[] = [];
  if (ids.cityId) {
    const c = await db.query.cities.findFirst({ where: eq(cities.id, ids.cityId) });
    if (c) parts.push(c.name);
  }
  if (ids.lgaId) {
    const l = await db.query.lgas.findFirst({ where: eq(lgas.id, ids.lgaId) });
    if (l && !parts.includes(l.name)) parts.push(l.name);
  }
  if (ids.stateId) {
    const s = await db.query.states.findFirst({ where: eq(states.id, ids.stateId) });
    if (s) parts.push(s.name);
  }
  return parts.join(", ");
}
