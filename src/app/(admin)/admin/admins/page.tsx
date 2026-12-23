import Link from "next/link";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { ADMIN_ROLE_LABELS, ADMIN_ROLES, effectivePermissions, PERMISSIONS, roleDefaults, type Permission } from "@/lib/permissions";
import { listAdminInvites, listAdmins } from "@/server/admin-console";
import { ROLE_TONE } from "../_components/labels";
import { StepUpBanner } from "../_components/step-up";
import { When } from "../_components/table";
import { AdminSessionActions, AssignAdminForm, CancelInvite, PermissionToggle } from "./admin-forms";

export const metadata = { title: "Admins & permissions · Admin" };
export const dynamic = "force-dynamic";

export default async function AdminsPage() {
  const viewer = await requireAdmin("admins.manage");
  const [admins, invites] = await Promise.all([listAdmins(), listAdminInvites()]);
  const perms = Object.keys(PERMISSIONS) as Permission[];
  return (
    <>
      <PageHeader
        title="Admins & permissions"
        description="Create admins, assign roles, and grant or revoke individual permissions. The Super Admin always has every permission and nobody can change their own access."
      />
      <StepUpBanner returnTo="/admin/admins" />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {admins.map((a) => {
            const effective = effectivePermissions(a.adminRole, a.overrides);
            const defaults = new Set(roleDefaults(a.adminRole!));
            const isSelf = a.id === viewer.id;
            return (
              <Card key={a.id} className="tl-card-hover">
                <CardHeader
                  title={
                    <Link href={`/admin/users/${a.id}`} className="hover:underline">
                      {a.fullName}
                    </Link>
                  }
                  description={a.email}
                  action={
                    <div className="flex flex-wrap justify-end gap-1">
                      <Badge tone={ROLE_TONE[a.adminRole!] ?? "warning"}>{ADMIN_ROLE_LABELS[a.adminRole!]}</Badge>
                      {a.status !== "active" && <Badge tone="danger">{a.status}</Badge>}
                      {a.mfaEnabledAt ? <Badge tone="success">Two-step on</Badge> : <Badge tone="warning">No two-step</Badge>}
                    </div>
                  }
                />
                <div className="space-y-4 px-5 pb-5">
                  <p className="text-xs text-ink-500">
                    Last seen <When d={a.lastSeenAt} /> · {Number(a.sessions)} active session{Number(a.sessions) === 1 ? "" : "s"} · {effective.size} of {perms.length} permissions
                  </p>
                  {a.adminRole === "super" ? (
                    <p className="text-sm text-ink-600">Super Admin — every permission, always. Role changes for other super admins are made on their user page.</p>
                  ) : (
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold text-brand-600">Permissions</summary>
                      <ul className="mt-3 divide-y divide-ink-100 rounded-[var(--radius-md)] border border-ink-100">
                        {perms
                          .filter((p) => p !== "admins.manage")
                          .map((p) => {
                            const o = a.overrides.find((x) => x.permission === p);
                            return (
                              <li key={p} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                  <p className="text-sm text-ink-800">{PERMISSIONS[p]}</p>
                                  <p className="text-xs text-ink-500">
                                    {effective.has(p) ? "Allowed" : "Not allowed"} · {o ? (o.granted ? "granted individually" : "revoked individually") : defaults.has(p) ? "role default" : "not in role"}
                                  </p>
                                </div>
                                {!isSelf && <PermissionToggle userId={a.id} permission={p} state={o ? (o.granted ? "grant" : "revoke") : "default"} />}
                              </li>
                            );
                          })}
                      </ul>
                    </details>
                  )}
                  {!isSelf && <AdminSessionActions userId={a.id} hasMfa={Boolean(a.mfaEnabledAt)} />}
                </div>
              </Card>
            );
          })}
        </div>
        <div className="order-first space-y-6 lg:order-none">
          <Card>
            <CardHeader title="Add an admin" description="With a confirmed account, the role starts at their next page load. Without one, it waits and starts when they sign up with that email and confirm it." />
            <div className="px-5 pb-5">
              <AssignAdminForm />
            </div>
          </Card>
          {invites.length > 0 && (
            <Card>
              <CardHeader title="Waiting to sign up" description="Access starts when they create an account with this email and confirm it." />
              <ul className="space-y-3 px-5 pb-5 text-sm">
                {invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-all font-medium text-ink-900">{i.email}</p>
                      <p className="text-xs text-ink-500">
                        {ADMIN_ROLE_LABELS[i.role]} · open until <When d={i.expiresAt} />
                      </p>
                    </div>
                    <CancelInvite id={i.id} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="What each role can do" />
            <ul className="space-y-3 px-5 pb-5 text-sm">
              {ADMIN_ROLES.map((r) => (
                <li key={r}>
                  <p className="font-semibold text-ink-900">{ADMIN_ROLE_LABELS[r]}</p>
                  <p className="text-xs text-ink-500">{r === "super" ? "Everything, including admins, settings and emergency controls." : roleDefaults(r).map((p) => PERMISSIONS[p]).join(" · ")}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
