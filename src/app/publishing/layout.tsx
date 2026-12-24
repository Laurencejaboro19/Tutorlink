import { AppHeader, SiteFooter, Workspace } from "@/components/shell";
import type { NavEntry } from "@/lib/navigation";
import { requirePublishing } from "@/server/publishing-access";

export default async function PublishingLayout({ children }: { children: React.ReactNode }) {
  const { user, c } = await requirePublishing();
  const nav: NavEntry[] = [
    { href: "/publishing", label: "Works", icon: "pen", exact: true },
    ...(c.manage ? [{ href: "/publishing/people", label: "Team", icon: "users" }] : []),
    ...(c.reports ? [{ href: "/publishing/results", label: "Results", icon: "chart" }] : []),
    { href: "/originals", label: "The public shelf", icon: "sparkle" },
  ];
  return (
    <>
      <AppHeader user={user} />
      <Workspace user={user} area={nav} title="Publishing">{children}</Workspace>
      <SiteFooter />
    </>
  );
}
