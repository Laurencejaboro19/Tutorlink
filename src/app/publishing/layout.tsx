import { AppHeader, SiteFooter, Workspace, type NavItem } from "@/components/shell";
import { requirePublishing } from "@/server/publishing-access";

export default async function PublishingLayout({ children }: { children: React.ReactNode }) {
  const { user, c } = await requirePublishing();
  const nav: NavItem[] = [
    { href: "/publishing", label: "Works", exact: true },
    ...(c.manage ? [{ href: "/publishing/people", label: "Team" }] : []),
    ...(c.reports ? [{ href: "/publishing/results", label: "Results" }] : []),
    { href: "/originals", label: "The public shelf" },
  ];
  return (
    <>
      <AppHeader user={user} />
      <Workspace nav={nav} title="Publishing">{children}</Workspace>
      <SiteFooter />
    </>
  );
}
