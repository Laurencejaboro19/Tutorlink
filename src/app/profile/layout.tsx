import { AppHeader, SiteFooter } from "@/components/shell";
import { requireUser } from "@/lib/auth";

export default async function ProfileLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <SiteFooter />
    </>
  );
}
