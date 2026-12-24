import Link from "next/link";
import { Badge, ButtonLink, Card, CardHeader } from "@/components/ui";
import { getCurrentSession, requireUser } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { listDevices } from "@/server/my-account";
import { Fact, SettingsHeader } from "../parts";
import { EndDevice, EndOtherDevices, PasswordForm } from "./security-forms";

export const metadata = { title: "Security" };
export const dynamic = "force-dynamic";

export default async function SecuritySettingsPage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  const session = (await getCurrentSession())!.session;
  const [devices, required] = await Promise.all([listDevices(user.id, session.id), user.adminRole ? getSetting("security.admin_mfa_required") : false]);
  return (
    <>
      <SettingsHeader title="Security" />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Signing in" />
          <dl className="px-5 pb-4">
            <Fact label="Email you sign in with">
              {user.email}{" "}
              <Link href="/profile#contact" className="font-semibold text-brand-600 hover:underline">
                Change
              </Link>
            </Fact>
            <Fact label="Last sign-in">{formatDateTime(user.lastSeenAt ?? user.createdAt)}</Fact>
            <Fact label="Security notices">Always on, in the app and by email</Fact>
          </dl>
        </Card>
        <Card id="two-step" className="scroll-mt-20">
          <CardHeader
            title="Two-step sign-in"
            description={user.adminRole && required ? "A code from an app on your phone, as well as your password. Admins must use it." : "A code from an app on your phone, as well as your password. We ask for it on each new sign-in."}
            action={user.mfaEnabledAt ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
          />
          <div className="px-5 pb-5">
            <ButtonLink href="/security/two-step" variant="outline">
              {user.mfaEnabledAt ? "Manage two-step sign-in" : "Turn it on"}
            </ButtonLink>
          </div>
        </Card>
        <Card id="devices" className="scroll-mt-20">
          <CardHeader title="Signed-in devices" description="See one you don't know? Sign it out, then change your password." />
          <div className="px-5 pb-5">
            <ul className="divide-y divide-ink-100">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-medium text-ink-900">
                      {d.name}
                      {d.current && <Badge tone="success">This device</Badge>}
                    </span>
                    <span className="block text-ink-500">
                      Last used {formatDateTime(d.lastActiveAt)}
                      {d.ip && <> · {d.ip}</>}
                    </span>
                  </span>
                  {!d.current && <EndDevice id={d.id} name={d.name} />}
                </li>
              ))}
            </ul>
            {devices.length > 1 && <EndOtherDevices />}
          </div>
        </Card>
        <Card id="password" className="scroll-mt-20">
          <CardHeader title="Change password" description="Your other devices are signed out when you do." />
          <PasswordForm />
        </Card>
      </div>
    </>
  );
}
