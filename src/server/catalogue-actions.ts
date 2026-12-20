"use server";

import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm } from "@/lib/validation";
import { createCategory, createCourse, deleteCourse, updateCategory, updateCourse } from "./catalogue";

type R = ActionResult<{ redirectTo?: string }> | null;

async function actor() {
  const u = await assertAdmin("courses.manage");
  return { id: u.id, adminRole: u.adminRole, permissions: u.permissions };
}

const optInt = z
  .union([z.literal(""), z.coerce.number().int().positive()])
  .optional()
  .transform((v) => (v === "" || v === undefined ? null : v));
const tags = z
  .string()
  .optional()
  .default("")
  .transform((s) => s.split(",").map((t) => t.trim()).filter(Boolean));

const courseSchema = z.object({
  name: z.string().trim().min(2, "Give the course a name").max(100),
  categoryId: optInt,
  description: z.string().trim().max(2000).optional().default(""),
  icon: z.string().trim().max(16).optional().default(""),
  tags,
  levels: z.array(z.string()).optional().default([]),
  prerequisites: z.string().trim().max(1000).optional().default(""),
  featured: z.literal("on").optional(),
});

export async function createCourseAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await actor();
    const parsed = parseForm(courseSchema, fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const d = parsed.data;
    const c = await createCourse(a, { ...d, featured: d.featured === "on" });
    return succeed(undefined, `“${c.name}” added. It now appears in tutor profiles, packages and search.`);
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateCourseAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await actor();
    const parsed = parseForm(courseSchema.extend({ id: z.coerce.number().int().positive(), sortOrder: z.coerce.number().int().min(-999).max(999).optional() }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const d = parsed.data;
    await updateCourse(a, d.id, { ...d, featured: d.featured === "on" });
    return succeed(undefined, "Course saved.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function setCourseActiveAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await actor();
    const id = z.coerce.number().int().positive().parse(fd.get("id"));
    const active = fd.get("active") === "true";
    await updateCourse(a, id, { active });
    return succeed(undefined, active ? "Course restored." : "Course archived: hidden from new choices, history kept.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function deleteCourseAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await actor();
    if (fd.get("confirm") !== "on") return fail("Tick “I understand” to continue.", { confirm: ["Required"] });
    await deleteCourse(a, z.coerce.number().int().positive().parse(fd.get("id")));
    return succeed(undefined, "Course deleted.");
  } catch (e) {
    return toActionError(e);
  }
}

const categorySchema = z.object({
  name: z.string().trim().min(2, "Give the category a name").max(100),
  parentId: optInt,
  description: z.string().trim().max(1000).optional().default(""),
  icon: z.string().trim().max(16).optional().default(""),
});

export async function createCategoryAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await actor();
    const parsed = parseForm(categorySchema, fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const c = await createCategory(a, parsed.data);
    return succeed(undefined, `Category “${c.name}” created.`);
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateCategoryAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await actor();
    const parsed = parseForm(categorySchema.extend({ id: z.coerce.number().int().positive(), active: z.enum(["true", "false"]).optional() }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const d = parsed.data;
    await updateCategory(a, d.id, { name: d.name, description: d.description, icon: d.icon, parentId: d.parentId, ...(d.active ? { active: d.active === "true" } : {}) });
    return succeed(undefined, "Category saved.");
  } catch (e) {
    return toActionError(e);
  }
}
