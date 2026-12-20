"use client";

import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { createCategoryAction, createCourseAction, deleteCourseAction, setCourseActiveAction, updateCategoryAction, updateCourseAction } from "@/server/catalogue-actions";
import { AdminForm, FieldError } from "../_components/forms";

type Opt = { id: number; label: string };
type Level = { value: string; label: string };
type Course = { id: number; name: string; categoryId: number | null; description: string; icon: string; tags: string; levels: string[]; prerequisites: string; featured: boolean; active: boolean; sortOrder: number };

function CourseFields({ categories, levels, course, prefix }: { categories: Opt[]; levels: Level[]; course?: Course; prefix: string }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[1fr_5rem]">
        <Field label="Course name" name="name" required>
          <Input id={`${prefix}-name`} name="name" defaultValue={course?.name} maxLength={100} required />
          <FieldError name="name" />
        </Field>
        <Field label="Icon" name="icon">
          <Input id={`${prefix}-icon`} name="icon" defaultValue={course?.icon} maxLength={16} placeholder="🧁" />
        </Field>
      </div>
      <Field label="Category" name="categoryId">
        <Select id={`${prefix}-cat`} name="categoryId" defaultValue={course?.categoryId ? String(course.categoryId) : ""}>
          <option value="">No category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Description" name="description">
        <Textarea id={`${prefix}-desc`} name="description" defaultValue={course?.description} rows={2} maxLength={2000} />
      </Field>
      <fieldset>
        <legend className="tl-label">Education levels</legend>
        <div className="grid grid-cols-2 gap-1">
          {levels.map((l) => (
            <Checkbox key={l.value} name="levels[]" value={l.value} defaultChecked={course?.levels.includes(l.value)} label={l.label} />
          ))}
        </div>
      </fieldset>
      <Field label="Tags (comma separated)" name="tags">
        <Input id={`${prefix}-tags`} name="tags" defaultValue={course?.tags} placeholder="waec, jamb, beginner" />
      </Field>
      <Field label="Prerequisites" name="prerequisites">
        <Input id={`${prefix}-pre`} name="prerequisites" defaultValue={course?.prerequisites} maxLength={1000} placeholder="e.g. Basic algebra" />
      </Field>
      <Checkbox name="featured" defaultChecked={course?.featured} label="Feature this course on the course list" />
    </>
  );
}

export function CourseForm({ categories, levels }: { categories: Opt[]; levels: Level[] }) {
  return (
    <AdminForm action={createCourseAction} hidden={{}} submitLabel="Add course">
      <CourseFields categories={categories} levels={levels} prefix="new" />
    </AdminForm>
  );
}

export function CourseEditor({ course, categories, levels }: { course: Course; categories: Opt[]; levels: Level[] }) {
  return (
    <details className="shrink-0">
      <summary className="cursor-pointer text-sm font-semibold text-brand-600 hover:underline">Edit</summary>
      <div className="mt-3 w-full max-w-md space-y-4 sm:w-96">
        <AdminForm action={updateCourseAction} hidden={{ id: String(course.id) }} submitLabel="Save course">
          <CourseFields categories={categories} levels={levels} course={course} prefix={`c${course.id}`} />
          <Field label="Sort order" name="sortOrder">
            <Input id={`c${course.id}-sort`} name="sortOrder" inputMode="numeric" defaultValue={String(course.sortOrder)} />
          </Field>
        </AdminForm>
        <div className="flex flex-wrap gap-3 border-t border-ink-100 pt-3">
          <AdminForm action={setCourseActiveAction} hidden={{ id: String(course.id), active: course.active ? "false" : "true" }} submitLabel={course.active ? "Archive" : "Restore"} variant="outline" />
          <AdminForm action={deleteCourseAction} hidden={{ id: String(course.id) }} submitLabel="Delete" variant="danger" confirm="Delete permanently (only possible if no tutor, package or challenge uses it)." />
        </div>
      </div>
    </details>
  );
}

export function CategoryForm({ categories, category }: { categories: Opt[]; category?: { id: number; name: string; parentId: number | null; description: string; icon: string; active: boolean } }) {
  const body = (
    <AdminForm action={category ? updateCategoryAction : createCategoryAction} hidden={category ? { id: String(category.id) } : {}} submitLabel={category ? "Save category" : "Add category"} variant={category ? "outline" : "primary"}>
      <div className="grid gap-3 sm:grid-cols-[1fr_5rem]">
        <Field label="Name" name="name" required>
          <Input id={`cat-${category?.id ?? "new"}-name`} name="name" defaultValue={category?.name} maxLength={100} required />
          <FieldError name="name" />
        </Field>
        <Field label="Icon" name="icon">
          <Input id={`cat-${category?.id ?? "new"}-icon`} name="icon" defaultValue={category?.icon} maxLength={16} />
        </Field>
      </div>
      <Field label="Inside" name="parentId">
        <Select id={`cat-${category?.id ?? "new"}-parent`} name="parentId" defaultValue={category?.parentId ? String(category.parentId) : ""}>
          <option value="">Top level (discipline)</option>
          {categories
            .filter((c) => c.id !== category?.id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
        </Select>
      </Field>
      <Field label="Description" name="description">
        <Input id={`cat-${category?.id ?? "new"}-desc`} name="description" defaultValue={category?.description} maxLength={1000} />
      </Field>
      {category && (
        <Field label="Visible" name="active">
          <Select id={`cat-${category.id}-active`} name="active" defaultValue={category.active ? "true" : "false"}>
            <option value="true">Visible</option>
            <option value="false">Hidden</option>
          </Select>
        </Field>
      )}
    </AdminForm>
  );
  if (!category) return body;
  return (
    <details>
      <summary className="cursor-pointer text-xs font-semibold text-ink-500 hover:text-ink-900">Edit category</summary>
      <div className="mt-3 w-full max-w-md sm:w-96">{body}</div>
    </details>
  );
}
