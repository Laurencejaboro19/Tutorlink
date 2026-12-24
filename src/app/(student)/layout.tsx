import { AppHeader, SiteFooter, Workspace } from "@/components/shell";
import { requireStudent } from "@/lib/auth";

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStudent();
  return (
    <>
      <AppHeader user={user} />
      <Workspace user={user} area="student" title={user.isGuardian ? "Family & learning" : "Student"}>
        {children}
      </Workspace>
      <SiteFooter />
    </>
  );
}
