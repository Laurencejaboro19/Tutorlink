import Link from "next/link";
import { Cover, priceLabel } from "@/components/product-card";
import { Badge, ButtonLink, Card, cn, EmptyState, PageHeader, Stat } from "@/components/ui";
import { listWorks, movesFor, originalsOverview, PUBLISHING_LABEL } from "@/server/originals";
import { PRODUCT_STATUS, type ProductStatus } from "@/server/products";
import { publishingStageCounts } from "@/server/product-stages";
import { requirePublishing } from "@/server/publishing-access";

export const metadata = { title: "Publishing" };
export const dynamic = "force-dynamic";

const STEPS: ProductStatus[] = ["draft", "in_development", "submitted", "editorial_review", "academic_review", "approved", "published", "archived"];

export default async function PublishingPage({ searchParams }: PageProps<"/publishing">) {
  const { actor, c } = await requirePublishing();
  const q = (await searchParams).status;
  const status = STEPS.includes(q as ProductStatus) ? (q as ProductStatus) : undefined;
  const [rows, o] = await Promise.all([listWorks(actor, status), originalsOverview()]);
  const moves = await Promise.all(rows.map((r) => movesFor(actor, r.p, c)));
  const n = publishingStageCounts(o.byStatus);
  return (
    <>
      <PageHeader title="TutorLink Originals" description={c.all ? "What we publish under our own name, from first draft to the shelf." : `You work here as ${c.roles.map((r) => PUBLISHING_LABEL[r].toLowerCase()).join(" and ")}.`} action={c.write ? <ButtonLink href="/publishing/new" variant="secondary">New work</ButtonLink> : undefined} />
      {c.all && <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4"><Stat label="Published" value={n.published} tone="brand" /><Stat label="In development" value={n.inWork} /><Stat label="Approved" value={n.approved} hint="Not on sale" /><Stat label="Rating" value={o.rating ?? "None"} hint={`${o.ratings} ${o.ratings === 1 ? "review" : "reviews"}`} /></div>}
      <nav className="mb-4 flex gap-2 overflow-x-auto" aria-label="Stage">
        {[undefined, ...STEPS].map((s) => <Link key={s ?? "all"} href={s ? `/publishing?status=${s}` : "/publishing"} aria-current={s === status ? "page" : undefined} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-sm", s === status ? "border-brand-600 bg-brand-600 text-white" : "border-ink-200 text-ink-700 hover:bg-ink-50")}>{s ? (s === "published" ? "Published" : PRODUCT_STATUS[s].label) : "All"}</Link>)}
      </nav>
      {!rows.length ? <EmptyState title={status ? "Nothing at this stage" : "No works yet"} description={c.write ? "Start one with a title and a short description. Files come next." : "Works appear here when they reach you."} /> : (
        <Card>
          <ul className="divide-y divide-ink-100">
            {rows.map(({ p, category, subject, by, sold }, i) => (
              <li key={p.id}>
                <Link href={`/publishing/${p.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-ink-50">
                  <span className="h-16 w-12 shrink-0 overflow-hidden rounded-[var(--radius-sm)] [&_span]:!text-[7px]"><Cover p={{ ...p, category }} className="!p-1" /></span>
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 font-medium text-ink-900">{p.title}</span><span className="block text-xs text-ink-500">{[category, subject, by, p.liveVersion ? `${priceLabel(p.priceNgn)}, ${sold} sold` : null].filter(Boolean).join(" · ")}</span></span>
                  <span className="flex flex-col items-end gap-1"><Badge tone={PRODUCT_STATUS[p.status].tone}>{p.status === "published" ? "Published" : PRODUCT_STATUS[p.status].label}</Badge>{moves[i][0] && !["archived", "published"].includes(p.status) && <span className="text-xs font-medium text-brand-600">{moves[i][0].label}</span>}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
