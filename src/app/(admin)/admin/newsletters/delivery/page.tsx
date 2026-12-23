import { Alert, Card, CardHeader, Checkbox, Field, Input, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { bulkSenderConfigured, emailProviderConfigured } from "@/lib/email";
import { getSettings } from "@/lib/settings";
import { formatDate } from "@/lib/time";
import { deliveryOverview } from "@/server/newsletter";
import { blockAddressAction, newsletterRulesAction, unblockAddressAction } from "@/server/newsletter-actions";
import { AdminForm, FieldError } from "../../_components/forms";
import { NewsTabs } from "../tabs";

export const metadata = { title: "Newsletter delivery · Admin" };
export const dynamic = "force-dynamic";

const pct = (n: number, of: number) => (of ? `${((n / of) * 100).toFixed(1)}%` : "0%");

export default async function DeliveryPage() {
  const viewer = await requireAdmin("newsletter.analytics");
  const [d, s] = await Promise.all([deliveryOverview(), getSettings(["newsletter.require_opt_in", "newsletter.require_approval", "newsletter.daily_cap", "newsletter.per_run"])]);
  const bulk = bulkSenderConfigured();
  return (
    <>
      <PageHeader title="Newsletters" />
      <NewsTabs at="/delivery" />
      {!bulk && (
        <Alert tone="warning" title={emailProviderConfigured() ? "Newsletters share the ordinary mailbox" : "Email is not set up"} className="mb-6">
          {emailProviderConfigured() ? `That mailbox is made for personal mail, so at most ${s["newsletter.daily_cap"]} newsletters go out a day and bounces are only seen when the mailbox refuses straight away.` : "Nothing can be sent yet."} For real volume, add a Resend account with your own domain: set RESEND_API_KEY, NEWSLETTER_FROM and RESEND_WEBHOOK_SECRET on Vercel.
        </Alert>
      )}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sent, last 24 hours" value={d.today} hint={`Limit ${s["newsletter.daily_cap"]}`} />
        <Stat label="Sent, 30 days" value={d.last30.sent} hint={`${d.last30.waiting} waiting`} />
        <Stat label="Failed, 30 days" value={d.last30.failed} hint={pct(d.last30.failed, d.last30.total)} />
        <Stat label="Said yes to newsletters" value={d.subs.yes} hint={`${d.subs.no} said no`} tone="brand" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Blocked addresses" description="Bounces and spam reports land here by themselves. No newsletter goes to these." />
          <div className="px-5 pb-5">
            {viewer.permissions.has("newsletter.audience") && (
              <AdminForm action={blockAddressAction} hidden={{}} submitLabel="Block address" variant="outline">
                <Input name="email" type="email" placeholder="name@example.com" aria-label="Email address" required />
                <FieldError name="email" />
                <Input name="note" placeholder="Reason" aria-label="Reason" maxLength={200} />
              </AdminForm>
            )}
            <ul className="mt-4 divide-y divide-ink-100 text-sm">
              {d.blocked.length === 0 && <li className="py-2 text-ink-600">None.</li>}
              {d.blocked.map((b) => (
                <li key={b.email} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{b.email}</span>
                    <span className="block text-xs text-ink-500">{b.reason} · {formatDate(b.createdAt)}{b.detail ? ` · ${b.detail}` : ""}</span>
                  </span>
                  {viewer.permissions.has("newsletter.audience") && <AdminForm action={unblockAddressAction} hidden={{ email: b.email }} submitLabel="Remove" variant="outline" inline />}
                </li>
              ))}
            </ul>
          </div>
        </Card>
        {viewer.permissions.has("settings.manage") && (
          <Card>
            <CardHeader title="Sending rules" />
            <div className="px-5 pb-5">
              <AdminForm action={newsletterRulesAction} hidden={{}} submitLabel="Save rules" stepUp>
                <Checkbox name="optIn" defaultChecked={s["newsletter.require_opt_in"]} label="Only write to people who said yes" />
                <p className="tl-help">Nigerian data protection rules ask for consent before promotional email. Switching this off writes to everyone who has not unsubscribed.</p>
                <Checkbox name="approval" defaultChecked={s["newsletter.require_approval"]} label="Other admins need approval before sending" />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Most in a day" name="cap"><Input id="cap" name="cap" type="number" min={1} defaultValue={s["newsletter.daily_cap"]} /></Field>
                  <Field label="Most every 15 minutes" name="perRun"><Input id="perRun" name="perRun" type="number" min={1} max={200} defaultValue={s["newsletter.per_run"]} /></Field>
                </div>
              </AdminForm>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
