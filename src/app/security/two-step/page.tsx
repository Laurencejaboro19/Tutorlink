import { AppHeader, SiteFooter } from "@/components/shell";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { APP_NAME } from "@/lib/brand";
import { getCurrentSession, getCurrentUser, requireUser } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { otpauthUri } from "@/lib/totp";
import { safeRedirectPath } from "@/lib/validation";
import { pendingTotpSecret } from "@/server/mfa";
import { DisableTwoStep, SetupTwoStep, StartSetup, VerifyTwoStep } from "./two-step-forms";

export const metadata = { title: "Two-step sign-in" };
export const dynamic = "force-dynamic";

export default async function TwoStepPage({ searchParams }: PageProps<"/security/two-step">) {
  // The one page that opens before the code has been given.
  const current = await getCurrentSession();
  const user = current?.user ?? (await requireUser({ allowIncompleteOnboarding: true }));
  const sp = await searchParams;
  const next = safeRedirectPath(typeof sp.next === "string" ? sp.next : null) ?? (user.adminRole ? "/admin" : "/settings/security");
  const required = Boolean(user.adminRole) && (await getSetting("security.admin_mfa_required"));
  const enabled = Boolean(user.mfaEnabledAt);
  const verified = Boolean(current?.session.mfaVerifiedAt);
  const pending = enabled ? null : await pendingTotpSecret(user.id);

  return (
    <>
      <AppHeader user={await getCurrentUser()} />
      <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6">
        <PageHeader
          eyebrow="Security"
          title="Two-step sign-in"
          description="A 6-digit code from an authenticator app on your phone, as well as your password. Use Google Authenticator, Microsoft Authenticator, 1Password, Authy or any TOTP app."
          action={enabled ? <Badge tone="success">On</Badge> : <Badge tone="warning">Off</Badge>}
        />
        {required && !enabled && (
          <Alert tone="warning" className="mb-6" title="Required for admins">
            Admin accounts must use two-step sign-in before opening the admin area.
          </Alert>
        )}
        {enabled && !verified && (
          <Card className="animate-rise">
            <CardHeader title="Enter your code" description="Open your authenticator app and type the current 6-digit code for TutorLink-NG. Lost your phone? Use one of your recovery codes instead." />
            <div className="px-5 pb-5">
              <VerifyTwoStep next={next} />
            </div>
          </Card>
        )}
        {enabled && verified && (
          <div className="space-y-6">
            <Alert tone="success">Two-step sign-in is on and this device is verified.</Alert>
            <Card>
              <CardHeader title="Turn off two-step sign-in" description={required ? "Needs your password and a current code. You will be asked to set it up again before opening Admin." : "Needs your password and a current code."} />
              <div className="px-5 pb-5">
                <DisableTwoStep />
              </div>
            </Card>
          </div>
        )}
        {!enabled &&
          (pending ? (
            <Card className="animate-rise">
              <CardHeader title="Add TutorLink-NG to your authenticator app" />
              <div className="space-y-4 px-5 pb-5 text-sm text-ink-700">
                <ol className="list-decimal space-y-2 pl-5">
                  <li>
                    On your phone, open your authenticator app and choose <strong>Add account</strong> → <strong>Enter a setup key</strong>.
                  </li>
                  <li>
                    Account: <strong>{APP_NAME}</strong> · Key: <code className="break-all rounded bg-ink-50 px-2 py-1 font-mono text-[13px] tracking-wider text-ink-900">{pending.match(/.{1,4}/g)?.join(" ")}</code> · Type: <strong>Time based</strong>.
                  </li>
                  <li>
                    On this phone you can also{" "}
                    <a className="font-semibold text-brand-600 underline" href={otpauthUri(pending, user.email, APP_NAME)}>
                      open the key in your authenticator app
                    </a>
                    .
                  </li>
                  <li>Type the 6-digit code the app shows to finish.</li>
                </ol>
                <SetupTwoStep next={next} />
              </div>
            </Card>
          ) : (
            <Card>
              <CardHeader title="Set up two-step sign-in" description="Takes about a minute. You'll get ten recovery codes to keep somewhere safe." />
              <div className="px-5 pb-5">
                <StartSetup />
              </div>
            </Card>
          ))}
      </main>
      <SiteFooter />
    </>
  );
}
