import { Badge, Card, CardHeader, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { LEVELS, levelLabel } from "@/server/reference";
import { catalogueTree, type CategoryNode } from "@/server/catalogue";
import { CategoryForm, CourseEditor, CourseForm } from "./course-forms";

export const metadata = { title: "Courses · Admin" };
export const dynamic = "force-dynamic";

function flatten(nodes: CategoryNode[], depth = 0): { id: number; label: string; depth: number }[] {
  return nodes.flatMap((n) => [{ id: n.id, label: `${"— ".repeat(depth)}${n.name}`, depth }, ...flatten(n.children, depth + 1)]);
}

function countCourses(n: CategoryNode): number {
  return n.courses.length + n.children.reduce((a, c) => a + countCourses(c), 0);
}

export default async function CoursesAdminPage() {
  await requireAdmin("courses.manage");
  const { roots, uncategorised } = await catalogueTree({ includeArchived: true });
  const options = flatten(roots);
  const total = roots.reduce((a, r) => a + countCourses(r), 0) + uncategorised.length;
  const levels = LEVELS.map((l) => ({ value: l.value, label: l.label }));

  const renderNode = (n: CategoryNode, depth: number) => (
    <section key={n.id} className={depth === 0 ? "tl-card p-5" : "mt-5 border-l-2 border-ink-100 pl-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={depth === 0 ? "text-lg font-bold text-ink-900" : "font-semibold text-ink-900"}>
          {n.icon && <span aria-hidden="true">{n.icon} </span>}
          {n.name} {!n.active && <Badge tone="neutral">Hidden</Badge>}
        </h3>
        <CategoryForm categories={options} category={{ id: n.id, name: n.name, parentId: n.parentId, description: n.description ?? "", icon: n.icon ?? "", active: n.active }} />
      </div>
      {n.courses.length > 0 && (
        <ul className="mt-3 divide-y divide-ink-100 rounded-[var(--radius-md)] border border-ink-100">
          {n.courses.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className={c.active ? "font-medium text-ink-900" : "font-medium text-ink-400 line-through"}>
                  {c.icon && <span aria-hidden="true">{c.icon} </span>}
                  {c.name} {c.featured && <Badge tone="teal">Featured</Badge>} {!c.active && <Badge tone="neutral">Archived</Badge>}
                </p>
                <p className="text-xs text-ink-500">
                  {c.tutors} tutor{c.tutors === 1 ? "" : "s"} · {c.packages} package{c.packages === 1 ? "" : "s"} · {c.bookings} booking{c.bookings === 1 ? "" : "s"}
                  {c.levels.length > 0 && ` · ${c.levels.map(levelLabel).join(", ")}`}
                </p>
              </div>
              <CourseEditor course={{ id: c.id, name: c.name, categoryId: c.categoryId, description: c.description ?? "", icon: c.icon ?? "", tags: c.tags.join(", "), levels: c.levels, prerequisites: c.prerequisites ?? "", featured: c.featured, active: c.active, sortOrder: c.sortOrder }} categories={options} levels={levels} />
            </li>
          ))}
        </ul>
      )}
      {n.children.map((ch) => renderNode(ch, depth + 1))}
    </section>
  );

  return (
    <>
      <PageHeader title="Courses & disciplines" description="The catalogue tutors teach from and learners search. Changes show at once in tutor profiles, package forms, search and the public course list — no code changes needed." />
      <div className="tl-stagger mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {roots.map((r) => (
          <Stat key={r.id} label={r.name} value={countCourses(r)} hint="courses" />
        ))}
        <Stat label="All courses" value={total} tone="brand" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">{roots.map((r) => renderNode(r, 0))}</div>
        <div className="order-first space-y-6 lg:order-none">
          <Card>
            <CardHeader title="Add a course" description="e.g. Baking under Non-Academia → Food & baking." />
            <div className="px-5 pb-5">
              <CourseForm categories={options} levels={levels} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Add a category" description="Leave the parent empty for a new top-level discipline." />
            <div className="px-5 pb-5">
              <CategoryForm categories={options} />
            </div>
          </Card>
          {uncategorised.length > 0 && (
            <Card>
              <CardHeader title="Not in a category" />
              <ul className="px-5 pb-5 text-sm">
                {uncategorised.map((c) => (
                  <li key={c.id}>{c.name}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
