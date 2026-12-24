import { Card, CardHeader } from "@/components/ui";
import { PushToggle } from "@/components/push-toggle";
import { requireUser } from "@/lib/auth";
import { emailProviderConfigured } from "@/lib/email";
import { effectiveInAppPrefs, effectivePrefs, effectivePushPrefs } from "@/lib/notification-prefs";
import { newsletterConsent } from "@/server/newsletter";
import { deviceCount, vapidKeys } from "@/server/push";
import { SettingsHeader } from "../parts";
import { NewsletterForm, NotificationForm } from "./notification-forms";

export const metadata = { title: "Notifications" };

export default async function NotificationSettingsPage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  const [keys, devices, news] = await Promise.all([vapidKeys(), deviceCount(user.id), newsletterConsent(user.id)]);
  return (
    <>
      <SettingsHeader title="Notifications" />
      <div className="space-y-6">
        <Card>
          <CardHeader title="What reaches you, and how" description="Every notice is kept in the app. Switching App off means it arrives without a red number." />
          <NotificationForm inApp={effectiveInAppPrefs(user)} email={effectivePrefs(user)} push={effectivePushPrefs(user)} emailWorks={emailProviderConfigured()} isTutor={user.isTutor} />
        </Card>
        <Card id="push" className="scroll-mt-20">
          <div className="px-5 py-5">
            <PushToggle publicKey={keys.publicKey} devices={devices} />
          </div>
        </Card>
        <Card id="newsletter" className="scroll-mt-20">
          <CardHeader title="Newsletter" description="Learning news, events and offers by email. Leaving it never stops messages about your bookings, money or account." />
          <NewsletterForm on={!!news} />
        </Card>
      </div>
    </>
  );
}
