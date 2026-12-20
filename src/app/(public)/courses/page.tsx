import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { catalogueTree, type CategoryNode, type CourseRow } from "@/server/catalogue";

export const metadata = { title: "Courses & skills", description: "Browse academic subjects, practical skills and technical courses, and find tutors for each." };
export const revalidate = 300;

function allCourses(n: CategoryNode): CourseRow[] {
  return [...n.courses, ...n.children.flatMap(allCourses)];
}

function CourseChip({ c }: { c: CourseRow }) {
  return (
    <Link href={`/tutors?subject=${c.id}`} className="tl-card tl-card-hover flex items-center justify-between gap-3 px-4 py-3">
      <span className="min-w-0">
        <span className="block truncate font-medium text-ink-900">
          {c.icon && <span aria-hidden="true">{c.icon} </span>}
          {c.name}
        </span>
        {c.description && <span className="block truncate text-xs text-ink-500">{c.description}</span>}
      </span>
      <span className="shrink-0 rounded-full bg-ink-50 px-2 py-0.5 text-xs font-semibold text-ink-600">{c.tutors > 0 ? `${c.tutors} tutor${c.tutors === 1 ? "" : "s"}` : "New"}</span>
    </Link>
  );
}

export default async function CoursesPage() {
  const { roots } = await catalogueTree();
  const featured = roots.flatMap(allCourses).filter((c) => c.featured);
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
      <PageHeader title="Courses & skills" description="From Primary 1 to doctoral research, from baking to machine learning. Pick a course to see tutors who teach it." />
      <nav aria-label="Disciplines" className="tl-stagger mb-8 grid gap-3 sm:grid-cols-3">
        {roots.map((r) => (
          <a key={r.id} href={`#${r.slug}`} className="tl-card tl-card-hover block p-5">
            <span className="text-2xl" aria-hidden="true">
              {r.icon}
            </span>
            <p className="mt-2 text-lg font-bold text-ink-900">{r.name}</p>
            <p className="text-sm text-ink-500">{r.description ?? `${allCourses(r).length} courses`}</p>
          </a>
        ))}
      </nav>
      {featured.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-xl font-bold text-ink-900">Featured</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((c) => (
              <CourseChip key={c.id} c={c} />
            ))}
          </div>
        </section>
      )}
      {roots.map((r) => (
        <section key={r.id} id={r.slug} className="mb-12 scroll-mt-24">
          <h2 className="text-2xl font-bold text-ink-900">
            <span aria-hidden="true">{r.icon} </span>
            {r.name}
          </h2>
          {r.courses.length > 0 && (
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {r.courses.map((c) => (
                <CourseChip key={c.id} c={c} />
              ))}
            </div>
          )}
          {r.children.map((ch) => (
            <div key={ch.id} className="mt-6">
              <h3 className="mb-2 font-semibold text-ink-700">
                {ch.icon && <span aria-hidden="true">{ch.icon} </span>}
                {ch.name}
              </h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {allCourses(ch).map((c) => (
                  <CourseChip key={c.id} c={c} />
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
