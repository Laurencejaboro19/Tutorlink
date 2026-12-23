import { Alert, Badge, Card, CardHeader, Checkbox, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { COMPONENT_LABELS, COMPONENTS, FEATURE_KEYS, FEATURES, ROLE_LABELS, VERIFY_ROLES, featureRules, roleRequirements } from "@/server/access";
import { IDENTITY_PROVIDERS } from "@/lib/liveness-options";
import { automaticChecks } from "@/server/identity-checks";
import { setFeatureRuleAction, setRoleRequirementsAction } from "@/server/verification-actions";
import { AdminForm } from "../../_components/forms";

export const metadata = { title: "Verification rules · Admin" };
export const dynamic = "force-dynamic";

const REQUIREMENT = { none: "No verification", actor: "The person acting is verified", both: "Both people are verified" } as const;

export default async function VerificationRulesPage() {
  await requireAdmin("verification.configure");
  const [rules, required] = await Promise.all([featureRules(), roleRequirements()]);
  const auto = await automaticChecks();
  const inUse = (key: string) => key === "mediapipe" || (key === "aws" ? auto?.liveness === "aws" : key === "smileid" && (auto?.identity === "dojah" || auto?.liveness === "dojah"));
  return (
    <>
      <PageHeader title="Verification rules" description="Which checks each role needs, and which features need them. Changes apply to the website, the app and direct requests alike." />
      <h2 className="mb-3 text-lg font-semibold text-ink-900">Checks for each role</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        {VERIFY_ROLES.map((r) => (
          <Card key={r}>
            <CardHeader title={ROLE_LABELS[r]} description={r === "student" ? "Adults only. Children are covered by their guardian." : undefined} />
            <div className="px-5 pb-5">
              <AdminForm action={setRoleRequirementsAction} hidden={{ role: r }} submitLabel="Save checks" stepUp>
                <div className="space-y-2">
                  {COMPONENTS.filter((c) => c !== "qualification" || r === "tutor").map((c) => (
                    <Checkbox key={c} name={`c_${c}`} value="1" defaultChecked={required[r].includes(c)} label={COMPONENT_LABELS[c]} />
                  ))}
                </div>
              </AdminForm>
            </div>
          </Card>
        ))}
      </div>
      <p className="mt-2 text-xs text-ink-500">Email is always needed. Tutors and guardians always need an identity check. Phone numbers are confirmed by a staff call, because no text-message service is connected yet.</p>

      <h2 className="mb-3 mt-8 text-lg font-semibold text-ink-900">What each feature needs</h2>
      <Card>
        <ul className="divide-y divide-ink-100">
          {FEATURE_KEYS.map((f) => (
            <li key={f} className="grid gap-3 px-5 py-4 md:grid-cols-[1fr_auto] md:items-start">
              <div>
                <p className="font-medium text-ink-900">{FEATURES[f].label}</p>
                <Badge tone={rules[f] === "none" ? "warning" : "success"} className="mt-1">
                  {REQUIREMENT[rules[f]]}
                </Badge>
              </div>
              <details className="md:w-80">
                <summary className="cursor-pointer text-sm font-semibold text-brand-600">Change</summary>
                <div className="mt-3">
                  <AdminForm action={setFeatureRuleAction} hidden={{ feature: f }} submitLabel="Save rule" stepUp inline>
                    <Select name="requirement" defaultValue={rules[f]} aria-label={`Requirement for ${FEATURES[f].label}`}>
                      {(Object.keys(REQUIREMENT) as (keyof typeof REQUIREMENT)[])
                        .filter((k) => k !== "both" || FEATURES[f].both)
                        .map((k) => (
                          <option key={k} value={k}>
                            {REQUIREMENT[k]}
                          </option>
                        ))}
                    </Select>
                  </AdminForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </Card>
      <p className="mt-2 text-xs text-ink-500">Verification is separate from plans. A verified tutor still gets only what their Free, Premium or Premium+ plan includes.</p>

      <h2 className="mb-3 mt-8 text-lg font-semibold text-ink-900">Outside verification services</h2>
      <Alert tone="info" title={auto ? "Connected. A person still gives final approval." : "None connected. Every decision is made by a person."} className="mb-3">
        The camera step uses a face tracker and random movements to help the reviewer. It is not certified to catch every fake, so it never approves anyone by itself. To connect a certified service, open Outside services.
      </Alert>
      <Card>
        <ul className="divide-y divide-ink-100">
          {IDENTITY_PROVIDERS.map((p) => (
            <li key={p.key} className="px-5 py-4 text-sm">
              <p className="font-medium text-ink-900">
                {p.name} <Badge tone={inUse(p.key) ? "success" : "neutral"}>{inUse(p.key) ? "In use" : "Not connected"}</Badge>
              </p>
              <p className="mt-1 text-ink-600">{p.summary}</p>
              <p className="mt-1 text-xs text-ink-500">Needs: {p.needs}</p>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
