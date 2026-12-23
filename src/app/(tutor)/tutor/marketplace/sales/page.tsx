import Link from "next/link";
import { ToSend } from "@/components/to-send";
import { Badge, Card, EmptyState, PageHeader, Pagination } from "@/components/ui";
import { requireTutor } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { DELIVERY_LABEL, listToSend } from "@/server/deliveries";
import { sellerSales } from "@/server/product-orders";

export const metadata = { title: "Marketplace sales" };
export const dynamic = "force-dynamic";

export default async function SalesPage({ searchParams }: PageProps<"/tutor/marketplace/sales">) {
  const user = await requireTutor();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const [d, sending] = await Promise.all([sellerSales(user.id, page), listToSend(user.id)]);
  const now = new Date();
  return (
    <>
      <PageHeader eyebrow={<Link href="/tutor/marketplace" className="hover:underline">← My Marketplace</Link>} title="Every sale" description="Sale price, our commission, and what is yours." />
      <ToSend rows={sending} />
      {!d.rows.length ? <EmptyState title="No sales yet" description="They show here as soon as a payment is confirmed." /> : (
        <Card>
          <ul className="divide-y divide-ink-100">
            {d.rows.map(({ o, buyer, issue, way }) => (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium text-ink-900">{o.quantity > 1 ? `${o.quantity} × ` : ""}{o.titleAtSale}</p>
                  <p className="text-xs text-ink-500">{formatDate(o.paidAt!)} · {buyer?.split(" ")[0] ?? "A student"} · {o.reference}</p>
                  {issue === "open" && <p className="text-xs text-warning-600">The buyer reported a problem. Our team is looking at it.</p>}
                </div>
                <div className="text-right">
                  <p className="font-semibold text-ink-900">{formatNgn(o.netPayableNgn)}</p>
                  <p className="text-xs text-ink-500">{formatNgn(o.grossNgn)}{Number(o.deliveryFeeNgn) ? ` with ${formatNgn(o.deliveryFeeNgn)} delivery,` : ""} less {formatNgn(o.commissionNgn)} commission</p>
                  {o.status === "refunded" ? <Badge tone="danger">Refunded</Badge> : way && way !== "arrived" ? <span className="text-xs text-ink-500">{DELIVERY_LABEL[way]}. You can withdraw it after it arrives.</span> : o.payableFrom && o.payableFrom > now ? <span className="text-xs text-ink-500">Withdraw from {formatDate(o.payableFrom)}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pagination page={page} pageCount={d.pageCount} hrefFor={(n) => `/tutor/marketplace/sales?page=${n}`} />
    </>
  );
}
