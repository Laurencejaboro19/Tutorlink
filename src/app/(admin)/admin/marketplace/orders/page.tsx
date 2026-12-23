import Link from "next/link";
import { ToSend } from "@/components/to-send";
import { Badge, Card, CardHeader, Field, Input } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { staffRefundAction } from "@/server/marketplace-admin-actions";
import { DELIVERY_LABEL, lateDeliveries, listToSend } from "@/server/deliveries";
import { adminOrders } from "@/server/product-orders";
import { AdminForm } from "../../_components/forms";
import { AdminPagination, FilterBar, FilterField, FilterInput, FilterSelect, pageNum, ResultCount, StatusBadge, str, TableWrap, When } from "../../_components/table";
import { MarketplaceHeader } from "../tabs";

export const metadata = { title: "Marketplace sales · Admin" };
export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/marketplace/orders">) {
  const admin = await requireAdmin(["marketplace.manage", "marketplace.reports"]);
  const sp = await searchParams;
  const f = { q: str(sp, "q"), status: str(sp, "status"), origin: str(sp, "origin") };
  const origin = ["tutor", "original"].includes(f.origin ?? "") ? f.origin : undefined;
  const manage = admin.permissions.has("marketplace.manage");
  const [d, sending, late] = await Promise.all([adminOrders({ ...f, origin, page: pageNum(sp) }), manage ? listToSend(null) : [], manage ? lateDeliveries() : []]);
  return (
    <>
      <MarketplaceHeader admin={admin} at="/orders" />
      <ToSend rows={sending} />
      {late.length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Late sellers" description="Printed orders the tutor has not sent in time. The buyer was told and can ask for a refund." />
          <ul className="divide-y divide-ink-100 text-sm">{late.map(({ o, seller }) => <li key={o.id} className="flex flex-wrap justify-between gap-2 px-5 py-3"><span>{o.titleAtSale}, {o.reference}</span><span className="text-ink-600">{seller} · paid <When d={o.paidAt} /></span></li>)}</ul>
        </Card>
      )}
      <FilterBar action="/admin/marketplace/orders">
        <FilterField label="Reference, title or buyer" name="q"><FilterInput name="q" value={f.q} /></FilterField>
        <FilterField label="Status" name="status"><FilterSelect name="status" value={f.status} options={["pending", "paid", "cancelled", "refunded"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} /></FilterField>
        <FilterField label="Shelf" name="origin"><FilterSelect name="origin" value={origin} options={[{ value: "tutor", label: "By tutors" }, { value: "original", label: "Originals" }]} /></FilterField>
      </FilterBar>
      <ResultCount total={d.total} page={d.page} pageCount={d.pageCount} />
      <TableWrap>
        <thead><tr><th>Sale</th><th>Buyer</th><th>Seller</th><th>Price</th><th>Commission</th><th>Seller gets</th><th>Status</th><th>Paid</th>{admin.permissions.has("marketplace.manage") && <th>Refund</th>}</tr></thead>
        <tbody>
          {d.rows.map(({ o, buyer, seller, way }) => (
            <tr key={o.id}>
              <td><Link href={o.origin === "tutor" ? `/admin/marketplace/${o.productId}` : `/publishing/${o.productId}`} className="font-medium text-brand-600 hover:underline">{o.titleAtSale}</Link><span className="block font-mono text-xs text-ink-500">{o.reference}</span></td>
              <td>{buyer}</td>
              <td>{o.origin === "original" ? <Badge tone="brand">Original</Badge> : seller}</td>
              <td>{formatNgn(o.grossNgn)}{Number(o.creditNgn) > 0 && <span className="block text-xs text-ink-500">{formatNgn(o.creditNgn)} in credits</span>}</td>
              <td>{o.origin === "original" ? "None" : formatNgn(o.commissionNgn)}</td>
              <td>{o.origin === "original" ? "None" : formatNgn(o.netPayableNgn)}</td>
              <td><StatusBadge status={o.status} />{way && o.status === "paid" && <span className="block text-xs text-ink-500">{DELIVERY_LABEL[way]}</span>}</td>
              <td><When d={o.paidAt} /></td>
              {admin.permissions.has("marketplace.manage") && <td className="!whitespace-normal">{o.status === "paid" && Number(o.grossNgn) > 0 && <details><summary className="cursor-pointer text-sm text-brand-600">Refund</summary><AdminForm action={staffRefundAction} hidden={{ id: o.id }} submitLabel="Open refund" variant="danger" className="mt-2 w-56 space-y-2"><Field label="Reason" name="note"><Input id={`r-${o.id}`} name="note" maxLength={500} /></Field></AdminForm></details>}</td>}
            </tr>
          ))}
        </tbody>
      </TableWrap>
      <AdminPagination base="/admin/marketplace/orders" params={f} page={d.page} pageCount={d.pageCount} />
    </>
  );
}
