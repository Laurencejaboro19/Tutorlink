import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { healthChecks } from "@/server/monitoring";

export const metadata = { title: "Platform health · Admin" };
export const dynamic = "force-dynamic";

const TONE = { ok: "success", warn: "warning", fail: "danger" } as const;
const LABEL = { ok: "OK", warn: "Check", fail: "Problem" } as const;

export default async function HealthPage() {
  await requireAdmin("security.monitor");
  const checks = await healthChecks();
  const bad = checks.filter((c) => c.status !== "ok").length;
  return (
    <>
      <PageHeader title="Platform health" description="Live checks. Admins with security monitoring also get one alert a day when anything here needs attention." />
      {bad === 0 ? <Alert tone="success" className="mb-4">Everything checked here looks fine.</Alert> : <Alert tone="warning" className="mb-4">{bad} check{bad === 1 ? "" : "s"} need attention.</Alert>}
      <Card>
        <CardHeader title="Checks" />
        <ul className="divide-y divide-ink-100" role="list">
          {checks.map((c) => (
            <li key={c.key} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span>
                <span className="block font-medium text-ink-900">{c.label}</span>
                <span className="text-ink-600">{c.detail}</span>
              </span>
              <Badge tone={TONE[c.status]}>{LABEL[c.status]}</Badge>
            </li>
          ))}
        </ul>
      </Card>
      <p className="mt-4 text-xs text-ink-500">Outside uptime checks and error tracking (for example a status-page or error-reporting service) are not connected yet. They would catch the site being down, which these checks cannot.</p>
    </>
  );
}
