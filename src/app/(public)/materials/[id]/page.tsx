import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, ButtonLink, Card, CardHeader, StarRating, buttonClass } from "@/components/ui";
import { Cover, OriginalMark, priceLabel } from "@/components/product-card";
import { getCurrentUser } from "@/lib/auth";
import { formatNgn, toKobo } from "@/lib/money";
import { sizeLabel, typeLabel } from "@/lib/product-files";
import { getSettings } from "@/lib/settings";
import { formatDate } from "@/lib/time";
import { can } from "@/server/access";
import { flutterwaveConfigured } from "@/server/flutterwave";
import { productQuote } from "@/server/product-orders";
import { productPage } from "@/server/products";
import { PUBLISHING_LABEL } from "@/server/originals";
import { MAX_COPIES } from "@/server/deliveries";
import { levelLabel, listStates } from "@/server/reference";
import { BuyForm } from "./buy-form";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/materials/[id]">) {
  const p = await productPage((await params).id, null).catch(() => null);
  return p ? { title: p.title, description: p.p.description.slice(0, 155) } : { title: "Study material" };
}

export default async function MaterialPage({ params }: PageProps<"/materials/[id]">) {
  const user = await getCurrentUser();
  const d = await productPage((await params).id, user);
  if (!d) notFound();
  const { p } = d;
  const original = p.origin === "original";
  const printed = p.delivery === "physical";
  const [quote, access, s, states] = await Promise.all([productQuote(user?.id ?? null, p), user ? can(user.id, "marketplace.buy") : null, getSettings(["marketplace.refund_days", "originals.imprint"]), printed ? listStates() : []]);
  const mine = user && p.sellerId === user.id;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <p className="mb-4 text-sm"><Link href={original ? "/originals" : "/materials"} className="text-brand-600 hover:underline">← {original ? "TutorLink Originals" : "Study materials"}</Link></p>
      <div className="grid gap-8 lg:grid-cols-[300px_1fr]">
        <div className="mx-auto w-full max-w-[300px]">
          <div className="aspect-[3/4] overflow-hidden rounded-[var(--radius-lg)] border border-ink-100 shadow-sm"><Cover p={{ ...d, category: d.category }} /></div>
          {d.previews.length > 0 && (
            <ul className="mt-4 space-y-2">
              {d.previews.map((f) => (
                <li key={f.id}><a href={`/api/products/files/${f.id}`} target="_blank" rel="noreferrer" className={buttonClass("outline", "sm", "w-full")}>Preview: {f.title}</a></li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-0">
          {original && <OriginalMark />}
          <h1 className="mt-2 text-2xl font-bold text-ink-900 sm:text-3xl">{d.title}</h1>
          <p className="mt-2 text-ink-600">
            {original ? <>Published by {s["originals.imprint"]}</> : <>By <Link href={`/tutors/${p.sellerId}`} className="font-medium text-brand-600 hover:underline">{d.seller}</Link></>}
            {d.rating && <span className="ml-3 inline-flex align-middle"><StarRating value={Number(d.rating)} count={d.ratings} /></span>}
          </p>
          <p className="mt-1 text-sm text-ink-500">{[d.category, d.subject, d.exam, d.level && levelLabel(d.level), d.length].filter(Boolean).join(" · ")}</p>

          <div className="tl-card mt-5 p-5">
            <p className="text-3xl font-bold text-ink-900">{priceLabel(d.priceNgn)}{printed && <span className="ml-2 text-base font-normal text-ink-600">{Number(p.deliveryFeeNgn) ? `+ ${formatNgn(p.deliveryFeeNgn)} delivery` : "free delivery"}</span>}</p>
            {printed && <p className="mt-1 text-sm text-ink-600">Printed, sent to your address. {p.deliveryNote}</p>}
            {printed && d.orderId && <p className="mt-2 text-sm"><Link href={`/library/${d.orderId}`} className="text-brand-600 hover:underline">See your last order</Link></p>}
            {d.orderId && !printed ? (
              <div className="mt-3"><p className="mb-3 text-sm text-success-600">You have this.</p><ButtonLink href={`/library/${d.orderId}`}>Open in My Library</ButtonLink></div>
            ) : mine ? (
              <p className="mt-2 text-sm text-ink-600">This is your product. <Link href={`/tutor/marketplace/${p.id}`} className="text-brand-600 hover:underline">Manage it</Link></p>
            ) : !user ? (
              <div className="mt-4"><ButtonLink href={`/login?next=/materials/${p.id}`}>Sign in to {Number(d.priceNgn) ? "buy" : "get it"}</ButtonLink></div>
            ) : printed && !p.stock ? (
              <Alert tone="info" className="mt-4">Sold out for now.</Alert>
            ) : !access!.ok ? (
              <Alert tone="info" title="Verification needed" className="mt-4">{access!.message} <Link href="/verify" className="font-semibold underline">Verify now</Link></Alert>
            ) : toKobo(d.priceNgn) > 0n && !flutterwaveConfigured() ? (
              <Alert tone="warning" className="mt-4">Payments are not set up on this site yet.</Alert>
            ) : (
              <BuyForm productId={p.id} priceNgn={d.priceNgn} balance={quote.balance} pct={quote.pct} printed={printed ? { feeNgn: p.deliveryFeeNgn, max: Math.min(MAX_COPIES, p.stock ?? 0), states: states.map((x) => x.name), name: user.fullName, phone: user.phone ?? "", original } : null} refundDays={s["marketplace.refund_days"]} />
            )}
          </div>

          <div className="mt-6 whitespace-pre-line text-ink-800">{p.description}</div>

          {(d.files.length > 0 || !printed) && <h2 className="mt-8 text-lg font-bold text-ink-900">{printed ? "Files that come with it" : "What you get"}</h2>}
          <ul className="mt-2 divide-y divide-ink-100 text-sm">
            {d.files.map((f) => (
              <li key={f.id} className="flex justify-between gap-3 py-2.5"><span className="min-w-0 truncate font-medium text-ink-900">{f.title}</span><span className="shrink-0 text-ink-500">{typeLabel(f.contentType)}{f.pages ? `, ${f.pages} pages` : ""} · {sizeLabel(f.sizeBytes)}</span></li>
            ))}
          </ul>
          {d.people.length > 0 && <p className="mt-4 text-sm text-ink-600">{d.people.map((x) => `${PUBLISHING_LABEL[x.role]}: ${x.name}`).join(". ")}.</p>}
          {d.versions[0] && <p className="mt-2 text-xs text-ink-500">Edition {d.versions[0].version}, {formatDate(d.versions[0].publishedAt)}</p>}

          <Card className="mt-8">
            <CardHeader title="Reviews" description="Only people who bought it can write one." />
            <ul className="divide-y divide-ink-100 px-5 pb-4">
              {d.reviews.length === 0 && <li className="py-3 text-sm text-ink-600">No reviews yet.</li>}
              {d.reviews.map((r) => (
                <li key={r.id} className="py-3"><div className="flex flex-wrap items-center gap-2 text-sm"><StarRating value={r.rating} /><span className="font-medium">{r.by}</span><span className="text-xs text-ink-500">{formatDate(r.at)}</span></div>{r.comment && <p className="mt-1 text-sm text-ink-700">{r.comment}</p>}</li>
              ))}
            </ul>
          </Card>
          <p className="mt-6 text-xs text-ink-500">Is this your work, sold without your permission? <Link href={`/materials/${p.id}/report`} className="underline">Report copyright</Link></p>
        </div>
      </div>
    </div>
  );
}
