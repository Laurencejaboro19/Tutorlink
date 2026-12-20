import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { disabledFeatures, maintenanceState, SWITCHABLE_FEATURES } from "@/lib/features";
import { getSetting } from "@/lib/settings";
import { StepUpBanner } from "../_components/step-up";
import { EmergencySwitch, FeaturesForm, LockdownForm } from "./emergency-forms";

export const metadata = { title: "Emergency controls · Admin" };
export const dynamic = "force-dynamic";

const SWITCHES = [
  { key: "emergency.payments_disabled", title: "Pause payments", desc: "No new checkouts start. Payments already made are still verified and applied, so nobody loses money." },
  { key: "emergency.premium_frozen", title: "Freeze premium activations", desc: "Blocks new paid upgrades, admin grants and activation codes. Existing premium keeps working." },
  { key: "emergency.registrations_closed", title: "Close new registrations", desc: "Sign-up is refused with a friendly message. Existing users can still sign in." },
  { key: "emergency.maintenance_mode", title: "Maintenance mode", desc: "Shows a maintenance notice and blocks bookings, payments and sign-ups for everyone except admins." },
] as const;

export default async function EmergencyPage() {
  await requireAdmin("emergency.control");
  const [values, disabled, maint] = await Promise.all([Promise.all(SWITCHES.map((s) => getSetting(s.key))), disabledFeatures(), maintenanceState()]);
  const anyOn = values.some(Boolean);
  return (
    <>
      <PageHeader
        title="Emergency controls"
        description="Act fast when something goes wrong: pause money movement, stop sign-ups, switch features off, or lock everything down. Each change needs your two-step code, a reason, and is recorded in the audit log."
        action={anyOn ? <Badge tone="danger">Controls active</Badge> : <Badge tone="success">Normal service</Badge>}
      />
      <StepUpBanner returnTo="/admin/emergency" />
      <div className="grid gap-4 md:grid-cols-2">
        {SWITCHES.map((s, i) => (
          <Card key={s.key} className={values[i] ? "border-danger-200" : undefined}>
            <CardHeader title={s.title} description={s.desc} action={values[i] ? <Badge tone="danger">On</Badge> : <Badge tone="neutral">Off</Badge>} />
            <div className="px-5 pb-5">
              <EmergencySwitch settingKey={s.key} on={Boolean(values[i])} />
            </div>
          </Card>
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Switch features off" description="Turn individual features off without taking the whole site down." />
          <div className="px-5 pb-5">
            <FeaturesForm features={[...SWITCHABLE_FEATURES]} disabled={[...disabled]} maintenanceMessage={maint.message} />
          </div>
        </Card>
        <Card className="border-danger-200">
          <CardHeader title="Security lockdown" description="One step: pauses payments, premium and sign-ups, turns on maintenance and signs out every other admin. Use when you suspect a compromised admin account or integration." />
          <div className="px-5 pb-5">
            <LockdownForm active={values.every(Boolean)} />
          </div>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title="Integrations" description="Payment, email and storage credentials live in Vercel environment variables, never in the database. To disable a compromised integration, remove or rotate its keys in Vercel (Project → Settings → Environment Variables) and redeploy; the matching feature then reports itself as not configured." />
      </Card>
    </>
  );
}
