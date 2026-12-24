import { AppHeader, SiteFooter, Workspace } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { SETTINGS_NAV } from "@/lib/settings-nav";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  return (
    <>
      <AppHeader user={user} />
      <Workspace user={user} area={SETTINGS_NAV} title="Settings">
        <div className="mx-auto max-w-3xl">{children}</div>
      </Workspace>
      <SiteFooter />
    </>
  );
}
