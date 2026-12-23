import Link from "next/link";
import { redirect } from "next/navigation";
import { priceLabel } from "@/components/product-card";
import { Badge, Card, CardHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { adminProducts, listForReview, PRODUCT_STATUS, type ProductStatus } from "@/server/products";
import { AdminPagination, FilterBar, FilterField, FilterInput, FilterSelect, pageNum, ResultCount, str, TableWrap } from "../_components/table";
import { MarketplaceHeader } from "./tabs";

export const metadata = { title: "Marketplace · Admin" };
export const dynamic = "force-dynamic";

export default async function AdminMarketplacePage({ searchParams }: PageProps<"/admin/marketplace">) {
  const admin = await requireAdmin(["marketplace.review", "marketplace.manage", "marketplace.reports"]);
  if (!admin.permissions.has("marketplace.review") && !admin.permissions.has("marketplace.manage")) redirect("/admin/marketplace/reports");
  const sp = await searchParams;
  const f = { q: str(sp, "q"), status: str(sp, "status") };
  const [queue, d] = await Promise.all([listForReview(), adminProducts({ ...f, origin: "tutor", page: pageNum(sp) })]);
  return (
    <>
      <MarketplaceHeader admin={admin} at="" />
      <Card className="mb-8">
        <CardHeader title={`Waiting for review (${queue.length})`} description="Oldest first." />
        <ul className="divide-y divide-ink-100">
          {!queue.length && <li className="px-5 pb-5 text-sm text-ink-600">Nothing is waiting.</li>}
          {queue.map(({ p, seller, category, warnings }) => (
            <li key={p.id}><Link href={`/admin/marketplace/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-ink-50"><span className="min-w-0"><span className="block font-medium text-ink-900">{(p.revision ?? p).title}</span><span className="text-xs text-ink-500">{seller} · {category} · {priceLabel(p.priceNgn)} · sent {p.submittedAt ? formatDate(p.submittedAt) : ""}</span></span><span className="flex gap-2">{warnings > 0 && <Badge tone="warning">Check the files</Badge>}<Badge tone="brand">{p.revisionStatus === "submitted" ? "Update" : "New"}</Badge></span></Link></li>
          ))}
        </ul>
      </Card>
      <FilterBar action="/admin/marketplace">
        <FilterField label="Title or seller" name="q"><FilterInput name="q" value={f.q} /></FilterField>
        <FilterField label="Status" name="status"><FilterSelect name="status" value={f.status} options={(["draft", "submitted", "rejected", "approved", "published", "suspended", "removed", "archived"] as ProductStatus[]).map((v) => ({ value: v, label: PRODUCT_STATUS[v].label }))} /></FilterField>
      </FilterBar>
      <ResultCount total={d.total} page={d.page} pageCount={d.pageCount} />
      <TableWrap>
        <thead><tr><th>Product</th><th>Seller</th><th>Price</th><th>Sold</th><th>Rating</th><th>Status</th></tr></thead>
        <tbody>
          {d.rows.map(({ p, seller, category, sold, rating }) => (
            <tr key={p.id}><td><Link href={`/admin/marketplace/${p.id}`} className="font-medium text-brand-600 hover:underline">{p.title}</Link><span className="block text-xs text-ink-500">{category}</span></td><td>{seller}</td><td>{priceLabel(p.priceNgn)}</td><td>{sold}</td><td>{rating ?? "None"}</td><td><Badge tone={PRODUCT_STATUS[p.status].tone}>{PRODUCT_STATUS[p.status].label}</Badge></td></tr>
          ))}
        </tbody>
      </TableWrap>
      <AdminPagination base="/admin/marketplace" params={f} page={d.page} pageCount={d.pageCount} />
    </>
  );
}
