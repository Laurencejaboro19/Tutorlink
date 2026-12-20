import { AppHeader, Workspace, adminNavFor } from "@/components/shell";
import { requireAdmin } from "@/lib/auth";
import { ADMIN_ROLE_LABELS } from "@/lib/permissions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  return (
    <>
      <AppHeader user={user} />
      <Workspace nav={adminNavFor(user.permissions)} title={`Admin · ${ADMIN_ROLE_LABELS[user.adminRole]}`}>
        {children}
      </Workspace>
    </>
  );
}
