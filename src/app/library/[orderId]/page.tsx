import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, Card, CardHeader, Field, PageHeader, Select, Textarea, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { FILE_TYPES, sizeLabel, typeLabel } from "@/lib/product-files";
import { getSetting } from "@/lib/settings";
import { formatDate } from "@/lib/time";
import { DELIVERY_LABEL } from "@/server/deliveries";
import { ISSUE_KINDS, issueKinds, libraryItem, reportUntil, type IssueKind } from "@/server/product-orders";
import { markArrivedAction, openIssueAction, reviewProductAction } from "@/server/product-actions";
import { MarkedVideo } from "./marked-video";
import { StarPicker } from "./star-picker";

export const metadata = { title: "My Library" };
export const dynamic = "force-dynamic";

const ISSUE_STATE = { open: ["We are looking at it", "warning"], refunding: ["Refund on its way", "brand"], refunded: ["Refunded", "success"], declined: ["Closed", "neutral"] } as const;

export default async function LibraryItemPage({ params }: PageProps<"/library/[orderId]">) {
  const user = await requireUser();
  const [d, days] = await Promise.all([libraryItem(user.id, (await params).orderId), getSetting("marketplace.refund_days")]);
  if (!d) notFound();
  const { o, p, files } = d;
  const refunded = o.status === "refunded";
  const printed = o.delivery === "physical";
  const way = d.delivery;
  const until = reportUntil(o, way?.arrivedAt ?? null, days);
  const inTime = !until || until > new Date();
  return (
    <>
      <PageHeader eyebrow={<Link href="/library" className="hover:underline">← My Library</Link>} title={p.title} description={`${d.seller && p.origin === "tutor" ? `By ${d.seller}` : "TutorLink Original"} · bought ${formatDate(o.paidAt!)}${Number(o.grossNgn) ? ` for ${formatNgn(o.grossNgn)}` : ""}`} action={o.paymentId ? <Link href={`/receipts/${o.paymentId}`} className={buttonClass("outline", "sm")}>Receipt</Link> : undefined} />
      {refunded && <Alert tone="info" className="mb-6">This purchase was refunded on {formatDate(o.refundedAt!)}{files.length || !printed ? ", so its files are closed" : ""}.</Alert>}
      {!refunded && p.status === "removed" && <Alert tone="warning" title="Taken down" className="mb-6">We removed this material, so its files are closed. Report a problem below to ask for your money back.</Alert>}
      {printed && way && !refunded && (
        <Card className="mb-6">
          <CardHeader title={way.status === "to_send" ? "Waiting to be sent" : DELIVERY_LABEL[way.status]} description={way.status === "to_send" ? (o.origin === "original" ? "We tell you when it is on its way." : "We tell you when the seller sends it.") : way.status === "sent" ? `Sent ${formatDate(way.sentAt!)} with ${way.courier}` : way.arrivedAt ? `${formatDate(way.arrivedAt)}${way.courier ? `, sent with ${way.courier}` : ""}` : undefined} />
          <div className="flex flex-wrap items-end justify-between gap-4 px-5 pb-5 text-sm">
            <p className="text-ink-700">{o.quantity} {o.quantity === 1 ? "copy" : "copies"}{!way.erasedAt && <> to <strong>{way.name}</strong>, {way.phone}<br />{way.address}, {way.state}</>}</p>
            {(way.status === "sent" || way.status === "to_send") && <ActionForm action={markArrivedAction} submitLabel="It has arrived" submitVariant={way.status === "sent" ? "primary" : "outline"}><input type="hidden" name="orderId" value={o.id} /></ActionForm>}
          </div>
        </Card>
      )}
      {files.length > 0 && (
        <Card>
          <CardHeader title="Files" description="Your copies carry your name and order number. Links work only for you." />
          <ul className="divide-y divide-ink-100">
            {files.map((f) => {
              const media = FILE_TYPES[f.contentType]?.group === "media";
              return (
                <li key={f.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="min-w-0 basis-52 flex-1"><span className="block font-medium text-ink-900">{f.title}</span><span className="text-xs text-ink-500">{typeLabel(f.contentType)}{f.pages ? `, ${f.pages} pages` : ""} · {sizeLabel(f.sizeBytes)}</span></span>
                    <span className="flex gap-2">
                      {!media && ["application/pdf", "image/png", "image/jpeg"].includes(f.contentType) && <a href={`/library/${o.id}/get/${f.id}`} target="_blank" rel="noreferrer" className={buttonClass("primary", "sm")}>Open</a>}
                      {f.contentType === "application/zip" && <a href={`/play/${o.id}/${f.id}`} className={buttonClass("primary", "sm")}>Start</a>}
                      <a href={`/library/${o.id}/get/${f.id}?how=download`} className={buttonClass("outline", "sm")}>Download</a>
                    </span>
                  </div>
                  {media && (f.contentType.startsWith("video") ? <MarkedVideo src={`/library/${o.id}/get/${f.id}`} label={`${user.fullName} · ${o.reference}`} /> : <audio controls preload="none" className="mt-3 w-full" src={`/library/${o.id}/get/${f.id}`} />)}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {d.versions.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="What changed since you bought it" />
          <ul className="space-y-2 px-5 pb-5 text-sm text-ink-700">{d.versions.map((v) => <li key={v.version}><strong>Edition {v.version}</strong>, {formatDate(v.publishedAt)}{v.notes ? `: ${v.notes}` : ""}</li>)}</ul>
        </Card>
      )}
      {!refunded && (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {(!printed || way?.status === "arrived") && <Card>
            <CardHeader title={d.review ? "Your review" : "Write a review"} description="Others see your first name and your stars." />
            <ActionForm action={reviewProductAction} submitLabel={d.review ? "Update review" : "Post review"} submitVariant="outline" className="space-y-4 px-5 pb-5">
              <input type="hidden" name="orderId" value={o.id} />
              <StarPicker value={d.review?.rating ?? 0} />
              <Textarea name="comment" defaultValue={d.review?.comment} maxLength={1500} placeholder="What was useful? What was missing?" aria-label="Your review" className="!min-h-[90px]" />
            </ActionForm>
          </Card>}
          <Card>
            <CardHeader title="Something wrong with it?" action={d.issue ? <Badge tone={ISSUE_STATE[d.issue.status][1]}>{ISSUE_STATE[d.issue.status][0]}</Badge> : undefined} />
            <div className="px-5 pb-5">
              {d.issue && <div className="mb-4 text-sm text-ink-700"><p><strong>{ISSUE_KINDS[d.issue.kind as IssueKind]}</strong>, {formatDate(d.issue.createdAt)}</p><p>{d.issue.message}</p>{d.issue.note && d.issue.status !== "open" && <p className="mt-2 rounded-[var(--radius-md)] bg-ink-50 p-3">Our answer: {d.issue.note}</p>}</div>}
              {(!d.issue || d.issue.status === "declined") &&
                (inTime ? (
                  <ActionForm action={openIssueAction} submitLabel="Report the problem" submitVariant="outline" className="space-y-3">
                    <input type="hidden" name="orderId" value={o.id} />
                    <Field label="What is wrong?" name="kind"><Select id="kind" name="kind">{issueKinds(o.delivery).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                    <Textarea name="message" maxLength={2000} placeholder="Tell us in a sentence or two" aria-label="What happened" className="!min-h-[90px]" required />
                    <p className="tl-help">Our team decides on a refund within a few days.</p>
                  </ActionForm>
                ) : (
                  <p className="text-sm text-ink-600">Problems can be reported within {days} days of {printed ? "arrival" : "buying"}. You can still <Link href="/support" className="text-brand-600 underline">write to support</Link>.</p>
                ))}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
