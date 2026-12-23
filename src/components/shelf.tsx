import Link from "next/link";
import { ButtonLink, EmptyState, Input, Pagination, Select, buttonClass, cn } from "@/components/ui";
import { ProductTile } from "@/components/product-card";
import { LEVELS, listExams, listSubjects } from "@/server/reference";
import { listCategories, searchProducts, type ShelfFilter } from "@/server/products";

type SP = Record<string, string | string[] | undefined>;
const s = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, 80) : "");
const n = (sp: SP, k: string) => (/^\d{1,9}$/.test(s(sp, k)) ? Number(s(sp, k)) : undefined);

/** Search, filters and results, shared by the marketplace and the Originals shelf. */
export async function Shelf({ base, sp, origin }: { base: string; sp: SP; origin?: "original" }) {
  const by = origin ?? (["tutor", "original"].includes(s(sp, "by")) ? (s(sp, "by") as "tutor") : undefined);
  const f: ShelfFilter = { origin: by, q: s(sp, "q"), subject: n(sp, "subject"), exam: n(sp, "exam"), level: LEVELS.some((l) => l.value === s(sp, "level")) ? s(sp, "level") : undefined, category: n(sp, "type"), max: n(sp, "max"), delivery: ["digital", "physical"].includes(s(sp, "how")) ? (s(sp, "how") as "digital") : undefined, sort: (["new", "popular", "rating", "price"].includes(s(sp, "sort")) ? s(sp, "sort") : "new") as ShelfFilter["sort"], page: n(sp, "page") };
  const [res, subjects, exams, cats] = await Promise.all([searchProducts(f), listSubjects(), listExams(), listCategories(by === "original" ? "originals" : by === "tutor" ? "marketplace" : undefined)]);
  const keep = { q: s(sp, "q"), subject: s(sp, "subject"), exam: s(sp, "exam"), level: s(sp, "level"), type: s(sp, "type"), max: s(sp, "max"), how: s(sp, "how"), sort: s(sp, "sort"), by: origin ? "" : s(sp, "by") };
  const href = (over: Record<string, string>) => `${base}?${new URLSearchParams(Object.entries({ ...keep, ...over }).filter(([, v]) => v))}`;
  const active = Object.entries(keep).filter(([k, v]) => v && !["sort", "by"].includes(k)).length;
  return (
    <>
      {!origin && (
        <nav className="mb-4 flex gap-2 overflow-x-auto" aria-label="Who made it">
          {[["", "Everything"], ["original", "TutorLink Originals"], ["tutor", "By tutors"]].map(([v, label]) => (
            <Link key={v} href={href({ by: v, type: "", page: "" })} aria-current={keep.by === v ? "page" : undefined} className={cn("shrink-0 rounded-full border px-4 py-2 text-sm font-medium", keep.by === v ? "border-brand-600 bg-brand-600 text-white" : "border-ink-200 text-ink-700 hover:bg-ink-50")}>
              {label}
            </Link>
          ))}
        </nav>
      )}
      <form action={base} className="tl-card mb-6 p-4">
        {keep.by && <input type="hidden" name="by" value={keep.by} />}
        <div className="flex gap-2">
          <Input name="q" type="search" defaultValue={keep.q} placeholder="Search by title or subject" aria-label="Search" className="flex-1" />
          <button className={buttonClass("primary")}>Search</button>
        </div>
        <details className="mt-3" open={active > (keep.q ? 1 : 0)}>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand-600">Filters{active - (keep.q ? 1 : 0) > 0 ? ` (${active - (keep.q ? 1 : 0)})` : ""}</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Select name="subject" defaultValue={keep.subject} aria-label="Subject"><option value="">Any subject</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            <Select name="level" defaultValue={keep.level} aria-label="Level"><option value="">Any level</option>{LEVELS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</Select>
            <Select name="exam" defaultValue={keep.exam} aria-label="Exam"><option value="">Any exam</option>{exams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            <Select name="type" defaultValue={keep.type} aria-label="Kind of material"><option value="">Any kind</option>{cats.map((x) => <option key={x.id} value={x.id}>{x.name}{!by && x.scope === "originals" ? " (Originals)" : ""}</option>)}</Select>
            <Select name="max" defaultValue={keep.max} aria-label="Price"><option value="">Any price</option><option value="0">Free</option>{[1000, 2500, 5000, 10000].map((x) => <option key={x} value={x}>Up to ₦{x.toLocaleString("en-NG")}</option>)}</Select>
            <Select name="how" defaultValue={keep.how} aria-label="How you get it"><option value="">Download or printed</option><option value="digital">Download</option><option value="physical">Printed</option></Select>
            <Select name="sort" defaultValue={f.sort} aria-label="Order"><option value="new">Newest first</option><option value="popular">Most bought</option><option value="rating">Best rated</option><option value="price">Lowest price</option></Select>
          </div>
        </details>
      </form>
      {res.rows.length ? (
        <>
          <p className="mb-3 text-sm text-ink-600">{res.total} {res.total === 1 ? "material" : "materials"}</p>
          <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-4">{res.rows.map((p) => <ProductTile key={p.id} p={p} />)}</div>
          <Pagination page={res.page} pageCount={res.pageCount} hrefFor={(page) => href({ page: String(page) })} />
        </>
      ) : (
        <EmptyState title={active ? "Nothing matches yet" : "The first materials are on their way"} description={active ? "Try fewer filters or another word." : origin ? "Our own books and guides will appear here as they are published." : "Tutors on Premium+ can sell notes, past questions and video lessons here."} action={active ? <ButtonLink href={base} variant="outline">Clear filters</ButtonLink> : <ButtonLink href="/challenges" variant="outline">Take today&apos;s challenge</ButtonLink>} />
      )}
    </>
  );
}
