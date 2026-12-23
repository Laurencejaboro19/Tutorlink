import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime } from "@/lib/time";
import { serviceStates } from "@/server/services";
import { switchServiceAction, tryServiceAction } from "@/server/services-actions";
import { AdminForm } from "../_components/forms";
import { StepUpBanner } from "../_components/step-up";

export const metadata = { title: "Outside services · Admin" };
export const dynamic = "force-dynamic";

const STATE = { no_keys: ["Off: needs an account", "neutral"], practice: ["Practice keys only", "warning"], ready: ["Ready, switched off", "info"], on: ["On", "success"] } as const;

export default async function ServicesPage() {
  await requireAdmin("settings.manage");
  const services = await serviceStates();
  return (
    <>
      <PageHeader title="Outside services" description="Parts of the platform that need another company. Each one is off until its account exists, and the platform says so instead of pretending." />
      <StepUpBanner returnTo="/admin/services" />
      <Alert tone="info" className="mb-6" title="To connect one">
        Open the account, then add the names listed under it to Vercel, in Settings then Environment Variables, for Production. Redeploy, press Try it here, then switch it on. Never paste a key into a message.
      </Alert>
      <div className="grid gap-6 lg:grid-cols-2">
        {services.map((s) => (
          <Card key={s.key}>
            <CardHeader title={s.label} action={<Badge tone={STATE[s.state][1]}>{STATE[s.state][0]}</Badge>} />
            <div className="space-y-4 px-5 pb-5 text-sm text-ink-700">
              <p>{s.does}</p>
              {s.state !== "on" && (
                <p className="text-ink-600">
                  <span className="font-semibold">Until then: </span>
                  {s.without}
                </p>
              )}
              <ul className="space-y-3">
                {s.options.map((o) => (
                  <li key={o.name} className="rounded-[var(--radius-md)] border border-ink-100 p-3">
                    <p className="font-medium text-ink-900">
                      {o.name} {s.provider?.name === o.name && <Badge tone="brand">Chosen</Badge>}
                    </p>
                    <p className="text-xs text-ink-500">
                      {o.where} · {o.cost}
                    </p>
                    {o.missing.length > 0 ? (
                      <p className="mt-2 text-xs text-ink-600">
                        Still needs:{" "}
                        {o.missing.map((m) => (
                          <code key={m} className="mr-1 inline-block break-all rounded bg-ink-100 px-1.5 py-0.5">
                            {m === "PAYOUTS_ENABLED" ? "PAYOUTS_ENABLED=true" : m}
                          </code>
                        ))}
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-ink-600">All its keys are in place.</p>
                    )}
                  </li>
                ))}
              </ul>
              {s.last && (
                <p className="text-xs text-ink-500">
                  Last used {formatDateTime(s.last.at)}: {s.last.ok ? "worked" : (s.last.note ?? "failed")}. Past 7 days: {s.recent.ok} worked, {s.recent.failed} failed.
                </p>
              )}
              {s.provider && (
                <div className="flex flex-wrap items-start gap-3">
                  <AdminForm action={tryServiceAction} hidden={{ service: s.key }} submitLabel="Try it" variant="outline" inline />
                  {(s.canSwitch || s.state === "on") && s.key !== "email" && s.key !== "payouts" && <AdminForm action={switchServiceAction} hidden={{ service: s.key, on: s.state === "on" ? "off" : "on" }} submitLabel={s.state === "on" ? "Switch off" : "Switch on"} variant={s.state === "on" ? "secondary" : "primary"} inline stepUp />}
                </div>
              )}
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
