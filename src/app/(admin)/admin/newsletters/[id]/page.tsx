import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Badge, Card, CardHeader, Field, Input, PageHeader, Select, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { emailProviderConfigured } from "@/lib/email";
import { DYNAMIC, renderNewsletter, SAMPLE, type DynamicKey } from "@/lib/newsletter-blocks";
import { formatDateTime } from "@/lib/time";
import { campaignResults, getCampaign, SEGMENTS, STATUS_LABEL, type Segment } from "@/server/newsletter";
import { cancelCampaignAction, copyCampaignAction, pauseCampaignAction, resumeCampaignAction, reviewCampaignAction, saveCampaignAction, scheduleCampaignAction, sendNowAction, submitCampaignAction, testCampaignAction } from "@/server/newsletter-actions";
import { dynamicData } from "@/server/newsletter-content";
import { AdminForm, FieldError } from "../../_components/forms";
import { Composer } from "../composer";
import { STATUS_TONE } from "../tabs";

export const metadata = { title: "Newsletter · Admin" };
export const dynamic = "force-dynamic";

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%");

export default async function NewsletterPage({ params }: PageProps<"/admin/newsletters/[id]">) {
  const viewer = await requireAdmin("newsletter.view");
  const { id } = await params;
  const c = /^[0-9a-f-]{36}$/.test(id) ? await getCampaign(id) : null;
  if (!c) notFound();
  const can = (p: Parameters<typeof viewer.permissions.has>[0]) => viewer.permissions.has(p);
  const editable = ["draft", "in_review", "approved"].includes(c.status);
  const live = await dynamicData(editable ? (Object.keys(DYNAMIC) as DynamicKey[]) : c.blocks.flatMap((b) => (b.type === "dynamic" ? [b.source] : [])), null);
  const results = c.startedAt && can("newsletter.analytics") ? await campaignResults(id) : null;
  const s = results?.stats;
  const hidden = { id };
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/newsletters" className="hover:underline">← Newsletters</Link>} title={c.name} description={c.audience.map((a) => SEGMENTS[a as Segment] ?? a).join(", ")} action={<Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>} />
      {c.reviewNote && <Alert tone="warning" title="Returned by the approver" className="mb-6">{c.reviewNote}</Alert>}
      {!emailProviderConfigured() && <Alert tone="warning" title="Email is not set up" className="mb-6">Nothing can be sent until the mail settings are added.</Alert>}

      {!["sent", "cancelled"].includes(c.status) && (
        <Card className="mb-6">
          <CardHeader title="Next step" description={c.status === "scheduled" && c.scheduledAt ? `Goes out ${formatDateTime(c.scheduledAt)}, Lagos time.` : c.status === "sending" ? "Sending now, a few at a time." : c.approvedAt ? `Approved ${formatDateTime(c.approvedAt)}.` : "Save your changes below first. A change after approval needs approving again."} />
          <div className="grid gap-5 px-5 pb-5 md:grid-cols-2 lg:grid-cols-3">
            {editable && can("newsletter.create") && <AdminForm action={testCampaignAction} hidden={hidden} submitLabel="Send me a test" variant="outline" inline />}
            {c.status === "draft" && can("newsletter.edit") && viewer.adminRole !== "super" && <AdminForm action={submitCampaignAction} hidden={hidden} submitLabel="Ask for approval" variant="secondary" inline />}
            {["draft", "in_review"].includes(c.status) && can("newsletter.approve") && (
              <AdminForm action={reviewCampaignAction} hidden={hidden} submitLabel="Save decision" variant="secondary">
                <Select name="outcome" aria-label="Decision" defaultValue="approve">
                  <option value="approve">Approve</option>
                  {c.status === "in_review" && <option value="return">Return to the writer</option>}
                </Select>
                {c.status === "in_review" && <Input name="note" placeholder="What should change" aria-label="Note" maxLength={300} />}
              </AdminForm>
            )}
            {(editable || c.status === "scheduled") && can("newsletter.schedule") && (
              <AdminForm action={scheduleCampaignAction} hidden={hidden} submitLabel={c.status === "scheduled" ? "Change the time" : "Schedule"} variant="outline">
                <Field label="Day and time (Lagos)" name="at">
                  <Input id="at" name="at" type="datetime-local" required />
                  <FieldError name="at" />
                </Field>
              </AdminForm>
            )}
            {(editable || c.status === "scheduled") && can("newsletter.send") && <AdminForm action={sendNowAction} hidden={hidden} submitLabel="Send now" inline />}
            {["scheduled", "sending"].includes(c.status) && can("newsletter.send") && <AdminForm action={pauseCampaignAction} hidden={hidden} submitLabel="Pause" variant="outline" inline />}
            {c.status === "paused" && can("newsletter.send") && <AdminForm action={resumeCampaignAction} hidden={hidden} submitLabel="Resume" variant="secondary" inline />}
            {can("newsletter.send") && <AdminForm action={cancelCampaignAction} hidden={hidden} submitLabel="Cancel newsletter" variant="danger" inline />}
          </div>
        </Card>
      )}

      {s && (
        <section className="mb-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Recipients" value={s.total} hint={s.waiting ? `${s.waiting} still waiting` : s.skipped ? `${s.skipped} skipped` : "All done"} />
            <Stat label="Handed to mail" value={s.sent} hint={s.delivered ? `${s.delivered} confirmed delivered` : "Accepted by the mail service"} tone="brand" />
            <Stat label="Failed" value={s.failed} hint={s.complained ? `${s.complained} marked as spam` : "After retries"} />
            <Stat label="Unsubscribed" value={s.unsubscribed} hint={pct(s.unsubscribed, s.sent)} />
            <Stat label="Opened" value={pct(s.opened, s.sent)} hint={`${s.opened} people. Mail apps hide some opens and invent others.`} />
            <Stat label="Clicked" value={pct(s.clicked, s.sent)} hint={`${s.clicked} people`} />
          </div>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            {results.links.length > 0 && (
              <Card>
                <CardHeader title="Links" />
                <ul className="divide-y divide-ink-100 px-5 pb-3 text-sm">
                  {results.links.map((l) => (
                    <li key={l.id} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{l.url}</span><span className="font-semibold">{l.clicks}</span></li>
                  ))}
                </ul>
              </Card>
            )}
            {results.problems.length > 0 && (
              <Card>
                <CardHeader title="Not delivered" />
                <ul className="divide-y divide-ink-100 px-5 pb-3 text-sm">
                  {results.problems.map((p) => (
                    <li key={p.email} className="py-2"><span className="font-medium">{p.email}</span> <span className="text-ink-500">· {p.status}, {p.attempts} tries</span><span className="block text-xs text-ink-500">{p.error}</span></li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </section>
      )}

      {editable && can("newsletter.edit") ? (
        <Composer key={c.updatedAt.toISOString()} action={saveCampaignAction} hidden={hidden} submitLabel="Save draft" name={c.name} alsoNotify={c.alsoNotify} segments={SEGMENTS} lockAudience={!can("newsletter.audience")} baseUrl="" dynamic={live} initial={{ subject: c.subject, preheader: c.preheader, blocks: c.blocks, audience: c.audience }} />
      ) : (
        <Card>
          <CardHeader title={c.subject} description={c.preheader || undefined} />
          <div className="mx-auto max-w-[640px] overflow-hidden px-5 pb-5" dangerouslySetInnerHTML={{ __html: renderNewsletter({ subject: c.subject, preheader: c.preheader, blocks: c.blocks, values: SAMPLE, dynamic: live, baseUrl: "" }).body }} />
        </Card>
      )}
      {can("newsletter.create") && (
        <div className="mt-6">
          <AdminForm action={copyCampaignAction} hidden={hidden} submitLabel="Copy to a new draft" variant="outline" inline />
        </div>
      )}
    </>
  );
}
