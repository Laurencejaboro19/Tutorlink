import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Cover, priceLabel } from "@/components/product-card";
import { Alert, Badge, Card, CardHeader, Field, PageHeader, StarRating, Textarea, buttonClass } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { sizeLabel, typeLabel } from "@/lib/product-files";
import { formatDateTime } from "@/lib/time";
import { decideProductAction, moderateProductAction, moderateReviewAction } from "@/server/marketplace-admin-actions";
import { reviewsForStaff } from "@/server/product-orders";
import { PRODUCT_STATUS, sellerState, staffProduct } from "@/server/products";
import { SCAN_LABELS } from "@/server/scanning";
import { levelLabel } from "@/server/reference";
import { AdminForm } from "../../_components/forms";
import { DL } from "../../_components/table";

export const metadata = { title: "Product · Admin" };
export const dynamic = "force-dynamic";

export default async function AdminProductPage({ params }: PageProps<"/admin/marketplace/[id]">) {
  const admin = await requireAdmin(["marketplace.review", "marketplace.manage"]);
  const d = await staffProduct((await params).id).catch(() => null);
  if (!d) notFound();
  const { p, files } = d;
  if (p.origin === "original") redirect(`/publishing/${p.id}`);
  const [state, reviews] = await Promise.all([sellerState(p.sellerId!), reviewsForStaff(p.id)]);
  const shown = p.revision ?? p;
  const waiting = p.status === "submitted" || p.revisionStatus === "submitted";
  const note = (id: string, help: string) => <Field label="Note to the seller" name="note" help={help}><Textarea id={id} name="note" maxLength={1000} className="!min-h-[80px]" /></Field>;
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/marketplace" className="hover:underline">← Marketplace</Link>} title={shown.title} action={p.status === "published" ? <Link href={`/materials/${p.id}`} className={buttonClass("outline", "sm")}>See it in the shop</Link> : undefined} />
      <div className="mb-6 flex flex-wrap gap-2"><Badge tone={PRODUCT_STATUS[p.status].tone}>{PRODUCT_STATUS[p.status].label}</Badge>{p.revisionStatus && <Badge tone="warning">Update: {p.revisionStatus}</Badge>}</div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card className="p-5">
            <div className="mb-4 flex gap-4"><div className="aspect-[3/4] w-28 shrink-0 overflow-hidden rounded-[var(--radius-md)] [&_span]:!text-[10px]"><Cover p={{ ...p, ...shown, category: d.category }} className="!p-2" /></div><p className="whitespace-pre-line text-sm text-ink-800">{shown.description}</p></div>
            <DL items={[{ label: "Seller", value: <Link href={`/admin/users/${p.sellerId}`} className="text-brand-600 hover:underline">{d.seller}</Link> }, { label: "Can sell now", value: state.canSell ? "Yes" : `No. ${state.reason}` }, { label: "Price", value: priceLabel(p.priceNgn) }, { label: "Kind", value: d.category }, ...(p.delivery === "physical" ? [{ label: "Printed", value: `${p.stock ?? 0} copies, delivery ${Number(p.deliveryFeeNgn) ? priceLabel(p.deliveryFeeNgn) : "free"}. ${p.deliveryNote}` }] : []), { label: "Subject and level", value: [d.subject, d.exam, shown.level && levelLabel(shown.level)].filter(Boolean).join(" · ") || null }, { label: "Sold", value: String(d.sold) }]} />
            {p.revision?.notes && <p className="mt-4 text-sm"><strong>What is new:</strong> {p.revision.notes}</p>}
          </Card>
          <Card>
            <CardHeader title="Files" description="Open each one before you decide. The checks here cannot find copied work, and find viruses only while the scanning service is on." />
            <ul className="divide-y divide-ink-100">
              {files.filter((f) => f.kind !== "rights").map((f) => (
                <li key={f.id} className="px-5 py-3 text-sm"><a href={f.contentType === "application/zip" ? `/play/review/${f.id}` : `/api/products/files/${f.id}`} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">{f.title}</a> <span className="text-ink-500">{f.kind === "preview" ? "Preview · " : ""}{typeLabel(f.contentType)}{f.pages ? `, ${f.pages} pages` : ""} · {sizeLabel(f.sizeBytes)}{f.addedIn > p.liveVersion && p.liveVersion ? " · new" : ""}</span>{SCAN_LABELS[f.scanStatus] && <p className="text-ink-500">{SCAN_LABELS[f.scanStatus]}</p>}{f.warnings.map((w) => <p key={w} className="text-warning-600">{w}</p>)}</li>
              ))}
            </ul>
          </Card>
          {p.rightsConfirmedAt && <Card className="p-5 text-sm text-ink-700"><p className="font-semibold text-ink-900">Seller&apos;s statement, {formatDateTime(p.rightsConfirmedAt)}</p><p className="mt-1">{p.rightsStatement}</p></Card>}
          {reviews.length > 0 && (
            <Card><CardHeader title="Reviews" /><ul className="divide-y divide-ink-100">{reviews.map((r) => <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3 text-sm"><div className="min-w-0 flex-1 basis-48"><StarRating value={r.rating} /> <span className="text-ink-500">{r.by}</span><p>{r.comment}</p></div>{admin.permissions.has("marketplace.manage") && <AdminForm action={moderateReviewAction} hidden={{ id: r.id, hide: r.status === "published" ? "on" : "" }} submitLabel={r.status === "published" ? "Hide" : "Show"} variant="outline" inline />}</li>)}</ul></Card>
          )}
          <Card><CardHeader title="History" /><ul className="space-y-2 px-5 pb-5 text-sm text-ink-600">{d.events.map(({ e, by }) => <li key={e.id}>{formatDateTime(e.createdAt)}: <strong className="text-ink-800">{PRODUCT_STATUS[e.toStatus as keyof typeof PRODUCT_STATUS]?.label ?? e.toStatus}</strong> by {by ?? "the system"}{e.note ? `. ${e.note}` : ""}</li>)}</ul></Card>
        </div>
        <div className="space-y-6">
          {waiting && admin.permissions.has("marketplace.review") && (
            <>
              {p.sellerId === admin.id && <Alert tone="info">This is your own product, so someone else has to review it.</Alert>}
              <Card className="p-5"><AdminForm action={decideProductAction} hidden={{ id: p.id, outcome: "approve" }} submitLabel="Approve" confirm="I opened every file. It matches its description, and I see no sign of copied work." /></Card>
              <Card className="p-5"><AdminForm action={decideProductAction} hidden={{ id: p.id, outcome: "return" }} submitLabel="Send back" variant="outline">{note("back", "Say what to change.")}</AdminForm></Card>
            </>
          )}
          {admin.permissions.has("marketplace.manage") && (
            <>
              {["published", "approved"].includes(p.status) && <Card className="p-5"><AdminForm action={moderateProductAction} hidden={{ id: p.id, to: "suspended" }} submitLabel="Suspend" variant="outline">{note("suspend", "Off sale while you look into it.")}</AdminForm></Card>}
              {p.status === "suspended" && <Card className="p-5"><AdminForm action={moderateProductAction} hidden={{ id: p.id, to: "published" }} submitLabel="Put back on sale">{note("restore", "What you found.")}</AdminForm></Card>}
              {!["removed", "archived"].includes(p.status) && p.liveVersion > 0 && <Card className="p-5"><AdminForm action={moderateProductAction} hidden={{ id: p.id, to: "removed" }} submitLabel="Remove for copyright" variant="danger" confirm="Nobody can open its files any more, buyers included. This cannot be undone.">{note("remove", "Which work it copies.")}</AdminForm></Card>}
            </>
          )}
        </div>
      </div>
    </>
  );
}
