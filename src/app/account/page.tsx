import { AppHeader, SiteFooter } from "@/components/shell";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { emailProviderConfigured } from "@/lib/email";
import { effectivePrefs, effectivePushPrefs } from "@/lib/notification-prefs";
import { newsletterConsent } from "@/server/newsletter";
import { deviceCount, vapidKeys } from "@/server/push";
import { listStates, locationLabel } from "@/server/reference";
import { AvatarForms } from "@/components/photo-forms";
import { AccountForms } from "./account-forms";
import { ThemeSelector } from "@/components/theme";

export const metadata = { title: "Account settings" };

export default async function AccountPage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  const [states, loc, keys, devices, news] = await Promise.all([listStates(), locationLabel(user), vapidKeys(), deviceCount(user.id), newsletterConsent(user.id)]);
  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <PageHeader title="Account settings" description={user.email} />
        <div className="space-y-6">
          <Card id="photo">
            <CardHeader title="Profile photo" description="Shown next to your name across TutorLink-NG, including your public tutor profile and your bookings." />
            <div className="px-5 pb-5">
              <AvatarForms name={user.displayName ?? user.fullName} avatarUrl={user.avatarUrl} />
            </div>
          </Card>
          <Card id="appearance">
            <CardHeader title="Appearance" description="Light, dark, or follow your device. Saved to your account, so your other devices use it too." />
            <div className="px-5 pb-5">
              <ThemeSelector signedIn />
            </div>
          </Card>
          <Card>
            <CardHeader title="Roles" description="One account can learn and teach." />
            <div className="flex flex-wrap gap-2 px-5 pb-5">
              {user.isStudent && <Badge tone="brand">Student</Badge>}
              {user.isTutor && <Badge tone="teal">Tutor</Badge>}
              {user.adminRole && <Badge tone="warning">Admin · {user.adminRole}</Badge>}
              {user.emailVerifiedAt ? <Badge tone="success">Email verified</Badge> : <Badge tone="warning">Email not verified</Badge>}
            </div>
          </Card>
          <AccountForms
            states={states}
            user={{ displayName: user.displayName, phone: user.phone, stateId: user.stateId, lgaId: user.lgaId, cityId: user.cityId, isStudent: user.isStudent, isTutor: user.isTutor }}
            locationText={loc}
            emailPrefs={effectivePrefs(user)}
            pushPrefs={effectivePushPrefs(user)}
            push={{ publicKey: keys.publicKey, devices }}
            newsletter={!!news}
            emailConfigured={emailProviderConfigured()}
          />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
