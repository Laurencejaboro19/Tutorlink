import Link from "next/link";
import { MoneyLines } from "@/components/sales-report";
import { buttonClass } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { salesReport, topSellers } from "@/server/product-orders";
import { reportRange } from "@/server/report-range";
import { FilterBar, FilterField, FilterInput, str, TableWrap } from "../../_components/table";
import { MarketplaceHeader } from "../tabs";

export const metadata = { title: "Marketplace reports · Admin" };
export const dynamic = "force-dynamic";

export default async function ReportsPage({ searchParams }: PageProps<"/admin/marketplace/reports">) {
  const admin = await requireAdmin("marketplace.reports");
  const sp = await searchParams;
  const r = reportRange(str(sp, "from"), str(sp, "to"));
  const [market, originals, sellers] = await Promise.all([salesReport("tutor", r.start, r.end), salesReport("original", r.start, r.end), topSellers(r.start, r.end)]);
  return (
    <>
      <MarketplaceHeader admin={admin} at="/reports" />
      <FilterBar action="/admin/marketplace/reports">
        <FilterField label="From" name="from"><FilterInput name="from" type="date" value={r.from} /></FilterField>
        <FilterField label="To" name="to"><FilterInput name="to" type="date" value={r.to} /></FilterField>
      </FilterBar>
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <MoneyLines title="Marketplace" description="Our income is the commission." r={market} origin="tutor" />
        <MoneyLines title="TutorLink Originals" description="All of it is ours." r={originals} origin="original" />
      </div>
      <div className="mb-8 flex flex-wrap gap-2">
        {([["tutor", "Download marketplace sales"], ["original", "Download Originals sales"]] as const).map(([o, label]) => <a key={o} href={`/admin/marketplace/reports/export?origin=${o}&from=${r.from}&to=${r.to}`} className={buttonClass("outline", "sm")}>{label}</a>)}
      </div>
      <h2 className="mb-3 text-lg font-bold text-ink-900">Sellers</h2>
      <TableWrap>
        <thead><tr><th>Seller</th><th>On sale</th><th>Sales</th><th>Gross</th><th>Commission</th><th>Earned</th><th>Rating</th><th>Refunds</th><th>Open problems</th></tr></thead>
        <tbody>
          {sellers.map((s) => <tr key={s.id}><td><Link href={`/admin/users/${s.id}`} className="font-medium text-brand-600 hover:underline">{s.name}</Link></td><td>{s.products}</td><td>{s.sales}</td><td>{formatNgn(s.gross)}</td><td>{formatNgn(s.commission)}</td><td>{formatNgn(s.earned)}</td><td>{s.rating ?? "None"}</td><td>{s.refunded}</td><td>{s.open}</td></tr>)}
          {!sellers.length && <tr><td colSpan={9}>No marketplace sales in these days.</td></tr>}
        </tbody>
      </TableWrap>
      <p className="mt-4 text-sm text-ink-500">Payouts to sellers go through the same <Link href="/admin/payments/payouts" className="text-brand-600 hover:underline">payouts page</Link> as session earnings. The commission rate is set per plan in <Link href="/admin/subscriptions" className="text-brand-600 hover:underline">Subscriptions</Link>.</p>
    </>
  );
}
