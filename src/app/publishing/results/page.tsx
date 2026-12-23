import Link from "next/link";
import { MoneyLines } from "@/components/sales-report";
import { Card, CardHeader, Input, PageHeader, Stat, buttonClass } from "@/components/ui";
import { formatNgn } from "@/lib/money";
import { originalsOverview, ratingsOf } from "@/server/originals";
import { bestSellers, salesBySubject, salesReport } from "@/server/product-orders";
import { publishingStageCounts } from "@/server/product-stages";
import { reportRange } from "@/server/report-range";
import { requirePublishing } from "@/server/publishing-access";

export const metadata = { title: "Results · Publishing" };
export const dynamic = "force-dynamic";

export default async function ResultsPage({ searchParams }: PageProps<"/publishing/results">) {
  await requirePublishing("reports");
  const sp = await searchParams;
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);
  const r = reportRange(s("from"), s("to"));
  const [o, money, best, subjects, ratings] = await Promise.all([originalsOverview(), salesReport("original", r.start, r.end), bestSellers("original", r.start, r.end), salesBySubject("original", r.start, r.end), ratingsOf("original")]);
  const n = publishingStageCounts(o.byStatus);
  const max = Math.max(1, ...subjects.map((x) => x.sales));
  return (
    <>
      <PageHeader eyebrow="Publishing" title="Results" />
      <form className="mb-6 flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium text-ink-700">From<Input name="from" type="date" defaultValue={r.from} /></label>
        <label className="text-sm font-medium text-ink-700">To<Input name="to" type="date" defaultValue={r.to} /></label>
        <button className={buttonClass("primary")}>Show</button>
        <a href={`/admin/marketplace/reports/export?origin=original&from=${r.from}&to=${r.to}`} className={buttonClass("outline")}>Download</a>
      </form>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4"><Stat label="Published" value={n.published} /><Stat label="In development" value={n.inWork} /><Stat label="Sales" value={money.sales} hint="In these days" tone="brand" /><Stat label="Rating" value={o.rating ?? "None"} hint={`${o.ratings} ${o.ratings === 1 ? "review" : "reviews"}`} /></div>
      <div className="grid gap-6 lg:grid-cols-2">
        <MoneyLines title="Revenue" description="All of it belongs to TutorLink-NG." r={money} origin="original" />
        <Card>
          <CardHeader title="Sales by subject" />
          <ul className="space-y-2 px-5 pb-5 text-sm">{subjects.map((x) => <li key={x.subject} className="grid grid-cols-[110px_1fr_auto] items-center gap-3"><span className="truncate text-ink-600">{x.subject}</span><span className="h-3 rounded-full bg-ink-100"><span className="block h-3 rounded-full bg-brand-600" style={{ width: `${(x.sales / max) * 100}%` }} /></span><span className="font-medium">{x.sales}, {formatNgn(x.gross)}</span></li>)}{!subjects.length && <li className="text-ink-600">No sales in these days.</li>}</ul>
        </Card>
        <Card>
          <CardHeader title="Best sellers" />
          <ol className="divide-y divide-ink-100 px-5 pb-4 text-sm">{best.map((b, i) => <li key={b.id} className="flex justify-between gap-3 py-2.5"><Link href={`/publishing/${b.id}`} className="min-w-0 truncate text-brand-600 hover:underline">{i + 1}. {b.title}</Link><span className="shrink-0">{b.sales}, {formatNgn(b.gross)}</span></li>)}{!best.length && <li className="py-2 text-ink-600">No sales in these days.</li>}</ol>
        </Card>
        <Card>
          <CardHeader title="Ratings and refunds" description="Since the start." />
          <ul className="divide-y divide-ink-100 px-5 pb-4 text-sm">{ratings.map((b) => <li key={b.id} className="flex justify-between gap-3 py-2.5"><span className="min-w-0 truncate">{b.title}</span><span className="shrink-0">{b.rating} from {b.n}{b.refunded ? `, ${b.refunded} refunded` : ""}</span></li>)}{!ratings.length && <li className="py-2 text-ink-600">No reviews yet.</li>}</ul>
        </Card>
      </div>
    </>
  );
}
