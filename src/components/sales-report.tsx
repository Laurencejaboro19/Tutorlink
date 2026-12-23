import { Card, CardHeader } from "@/components/ui";
import { formatNgn } from "@/lib/money";
import type { SalesReport } from "@/server/product-orders";

/** The money lines of a report, in the order they add up. */
export function MoneyLines({ title, description, r, origin }: { title: string; description: string; r: SalesReport; origin: "tutor" | "original" }) {
  const lines: [string, string, boolean?][] = origin === "tutor"
    ? [["Gross sales", formatNgn(r.gross)], ["Sellers' share", formatNgn(r.sellerEarnings)], ["Our commission", formatNgn(r.commission)], ["Processing charges", formatNgn(r.fees)], ["Charges paid by sellers", formatNgn(r.feesFromSellers)], ["Credits we paid for", formatNgn(r.credits)], ["Net revenue", formatNgn(r.net), true], ["Refunded", `${formatNgn(r.refunded)} (${r.refundedCount})`]]
    : [["Gross revenue", formatNgn(r.gross)], ["Processing charges", formatNgn(r.fees)], ["Credits we paid for", formatNgn(r.credits)], ["Net revenue", formatNgn(r.net), true], ["Refunds and reversals", `${formatNgn(r.refunded)} (${r.refundedCount})`]];
  return (
    <Card>
      <CardHeader title={title} description={`${r.sales} ${r.sales === 1 ? "sale" : "sales"}. ${description}`} />
      <dl className="divide-y divide-ink-100 px-5 pb-4 text-sm">{lines.map(([k, v, strong]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className={strong ? "font-semibold text-ink-900" : "text-ink-600"}>{k}</dt><dd className={strong ? "font-bold text-ink-900" : "font-medium text-ink-900"}>{v}</dd></div>)}</dl>
    </Card>
  );
}
