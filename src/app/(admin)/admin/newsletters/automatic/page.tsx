import Link from "next/link";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { WEEKDAYS } from "@/lib/moments";
import { formatDateTime } from "@/lib/time";
import { automationStatusAction } from "@/server/newsletter-actions";
import { listAutomations, type Automation } from "@/server/newsletter-automations";
import { AdminForm } from "../../_components/forms";
import { NewsTabs, STATUS_TONE } from "../tabs";

export const metadata = { title: "Automatic newsletters · Admin" };
export const dynamic = "force-dynamic";

const hour = (h = 9) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
function whenLabel(a: Automation) {
  const h = hour(a.config.hour);
  return { signup: "Soon after someone joins", weekly: `Every ${WEEKDAYS[a.config.weekday ?? 1]} at ${h}`, monthly: `Day ${a.config.day ?? 1} of each month at ${h}`, moment: `On the day, at ${h}`, new_content: `When there is something new, at ${h}` }[a.trigger];
}

export default async function AutomaticPage() {
  const viewer = await requireAdmin("newsletter.view");
  const rows = await listAutomations();
  const approve = viewer.permissions.has("newsletter.approve");
  const btn = (key: string, status: string, label: string, variant: "secondary" | "outline" = "outline") => <AdminForm action={automationStatusAction} hidden={{ key, status }} submitLabel={label} variant={variant} inline />;
  return (
    <>
      <PageHeader title="Newsletters" description="These write and send themselves. Read the words of each one before you switch it on." />
      <NewsTabs at="/automatic" />
      {rows.every((r) => r.status === "off") && <Alert tone="info" className="mb-6">All automatic newsletters are off. Nothing goes out until you switch one on.</Alert>}
      <Card>
        <ul className="divide-y divide-ink-100">
          {rows.map((a) => (
            <li key={a.key} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1 basis-64">
                <Link href={`/admin/newsletters/automatic/${a.key}`} className="font-semibold text-ink-900 hover:text-brand-600">{a.name}</Link>
                <p className="text-sm text-ink-600">{a.description}</p>
                <p className="text-xs text-ink-500">{whenLabel(a)}{a.lastRunAt ? ` · last ${formatDateTime(a.lastRunAt)}` : ""}</p>
              </div>
              <Badge tone={STATUS_TONE[a.status]}>{{ off: "Off", active: "On", paused: "Paused" }[a.status]}</Badge>
              {approve && (
                <div className="flex gap-2">
                  {a.status !== "active" && btn(a.key, "active", a.status === "paused" ? "Resume" : "Switch on", "secondary")}
                  {a.status === "active" && btn(a.key, "paused", "Pause")}
                  {a.status !== "off" && btn(a.key, "off", "Switch off")}
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
