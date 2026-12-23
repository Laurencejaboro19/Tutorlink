import Link from "next/link";
import { Cover, priceLabel } from "@/components/product-card";
import { Alert, Badge, ButtonLink, Card, CardHeader, EmptyState, PageHeader, StarRating, Stat } from "@/components/ui";
import { requireTutor } from "@/lib/auth";
import { formatNgn, fromKobo, subNgn, toKobo } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { requestableBalance } from "@/server/payouts";
import { countToSend } from "@/server/deliveries";
import { sellerDashboard } from "@/server/product-orders";
import { listOwnProducts, PRODUCT_STATUS, sellerState } from "@/server/products";

export const metadata = { title: "My Marketplace" };
export const dynamic = "force-dynamic";

const month = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-NG", { month: "short", year: "numeric" });

export default async function MarketplacePage() {
  const user = await requireTutor();
  const [toSend, state, rows, d, bal] = await Promise.all([countToSend(user.id), sellerState(user.id), listOwnProducts(user.id), sellerDashboard(user.id), requestableBalance(user.id)]);
  if (!state.canSell && !rows.length && !d.sales)
    return (
      <>
        <PageHeader eyebrow="Tutor" title="My Marketplace" />
        <EmptyState title={state.premiumPlus ? "Verify your account to start selling" : "Sell your notes, past questions and lessons"} description={`${state.reason} Our team checks each material, students pay on the site, and your earnings go to your balance.`} action={<ButtonLink href={state.premiumPlus ? "/verify" : "/tutor/subscription"}>{state.premiumPlus ? "Go to verification" : "See Premium+"}</ButtonLink>} />
      </>
    );
  const max = Math.max(1, ...d.months.map((m) => Number(m.earned)));
  return (
    <>
      <PageHeader eyebrow="Tutor" title="My Marketplace" description={state.canSell ? `Sell learning materials to students. TutorLink-NG keeps ${Number(state.commissionPct)}% of each sale on your plan.` : undefined} action={state.canSell ? <ButtonLink href="/tutor/marketplace/new" variant="secondary">Add a product</ButtonLink> : undefined} />
      {!state.canSell && (
        <Alert tone="warning" title="You cannot add or change products right now" className="mb-6">
          {state.reason} {state.stillOnSaleUntil ? `Your products stay on sale until ${formatDate(state.stillOnSaleUntil)}, then they are hidden.` : "Your products are hidden from the shop."} People who bought them keep them, and your earnings are safe. <Link href={state.premiumPlus ? "/verify" : "/tutor/subscription"} className="font-semibold underline">{state.premiumPlus ? "Verify" : "Renew Premium+"}</Link>
        </Alert>
      )}
      {toSend > 0 && <Alert tone="info" title={`${toSend} printed ${toSend === 1 ? "order is" : "orders are"} waiting for you to send`} className="mb-6"><Link href="/tutor/marketplace/sales" className="font-semibold underline">See the addresses</Link></Alert>}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Products" value={d.total} hint={`${d.published} on sale, ${d.pending} in review`} />
        <Stat label="Sales" value={d.sales} hint={d.refunded ? `${d.refunded} refunded` : "Completed and paid"} />
        <Stat label="Gross revenue" value={formatNgn(d.gross)} hint={`Commission ${formatNgn(d.commission)}`} />
        <Stat label="Your earnings" value={formatNgn(d.earned)} hint={Number(d.held) ? `${formatNgn(d.held)} not ready to withdraw yet` : "Ready to withdraw"} tone="brand" />
        <Stat label="Pending payouts" value={formatNgn(fromKobo(toKobo(bal.pendingRequested) + toKobo(bal.inFlight)))} hint="All your earnings together" />
        <Stat label="Paid out" value={formatNgn(subNgn(bal.paidOut, bal.inFlight))} hint={<Link href="/tutor/earnings" className="text-brand-600 hover:underline">Earnings and payouts</Link>} />
      </div>
      <Card className="mb-6">
        <CardHeader title="Your products" />
        <ul className="divide-y divide-ink-100">
          {rows.map(({ p, category, sold, gross, rating, ratings }) => (
            <li key={p.id}>
              <Link href={`/tutor/marketplace/${p.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-ink-50">
                <span className="h-16 w-12 shrink-0 overflow-hidden rounded-[var(--radius-sm)] [&_span]:!text-[7px]"><Cover p={{ ...p, category, coverAssetId: (p.revision ?? p).coverAssetId }} className="!p-1" /></span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-medium text-ink-900">{p.title}</span>
                  <span className="block text-xs text-ink-500">{priceLabel(p.priceNgn)} · {category} · {sold} sold{Number(gross) ? `, ${formatNgn(gross)}` : ""}</span>
                  {rating && <StarRating value={Number(rating)} count={ratings} />}
                </span>
                <span className="flex flex-col items-end gap-1"><Badge tone={PRODUCT_STATUS[p.status].tone}>{PRODUCT_STATUS[p.status].label}</Badge>{p.revisionStatus && <span className="text-xs text-ink-500">{p.revisionStatus === "submitted" ? "Update in review" : p.revisionStatus === "rejected" ? "Update needs changes" : "Update not sent"}</span>}</span>
              </Link>
            </li>
          ))}
          {!rows.length && <li className="px-5 py-6 text-sm text-ink-600">Nothing here yet. Your first product can be a set of past questions with your own answers.</li>}
        </ul>
      </Card>
      {d.months.length > 0 && (
        <Card>
          <CardHeader title="Earnings by month" action={<Link href="/tutor/marketplace/sales" className="text-sm font-medium text-brand-600 hover:underline">Every sale</Link>} />
          <ul className="space-y-2 px-5 pb-5 text-sm">
            {d.months.map((m) => (
              <li key={m.month} className="grid grid-cols-[72px_1fr_auto] items-center gap-3"><span className="text-ink-600">{month(m.month)}</span><span className="h-3 rounded-full bg-ink-100"><span className="block h-3 rounded-full bg-brand-600" style={{ width: `${Math.max(2, (Number(m.earned) / max) * 100)}%` }} /></span><span className="font-medium">{formatNgn(m.earned)} <span className="font-normal text-ink-500">({m.sales})</span></span></li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
