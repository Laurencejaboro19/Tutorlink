import Link from "next/link";
import { notFound } from "next/navigation";
import { RoleSteps } from "@/components/verification";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { orNotFound } from "@/lib/or-not-found";
import { formatDate, formatDateTime } from "@/lib/time";
import { ACCESS_LABELS, ACCESS_TONES, ROLE_LABELS } from "@/server/access";
import { confirmPhoneAction } from "@/server/verification-actions";
import { accessDetail } from "@/server/verification-admin";
import { AdminForm } from "../../../_components/forms";
import { AccessForm } from "./access-form";

export const metadata = { title: "Verification · Admin" };
export const dynamic = "force-dynamic";

export default async function AccessPersonPage({ params }: PageProps<"/admin/verification/people/[id]">) {
  const admin = await requireAdmin("verification.review");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { user, roles, history } = await orNotFound(accessDetail(admin, id));
  const own = user.id === admin.id;
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/verification/people" className="text-brand-600 hover:underline">
          ← Verified access
        </Link>
      </p>
      <PageHeader title={user.fullName} description={user.email} />
      {own && (
        <Alert tone="warning" className="mb-4">
          This is your own account. Another reviewer must decide it.
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {roles.map((s) => (
          <Card key={s.role}>
            <CardHeader title={ROLE_LABELS[s.role]} description={s.expiresAt && s.approved ? `Approved until ${formatDate(s.expiresAt)}` : (s.reason ?? undefined)} action={<Badge tone={ACCESS_TONES[s.status]}>{ACCESS_LABELS[s.status]}</Badge>} />
            <div className="space-y-4 px-5 pb-5">
              <RoleSteps state={s} />
              <p className="text-xs text-ink-500">
                <Link href={`/admin/verification?status=all`} className="text-brand-600 hover:underline">Submissions</Link>
                {s.role === "tutor" && (
                  <>
                    {" · "}
                    <Link href={`/admin/tutors/${user.id}`} className="text-brand-600 hover:underline">Qualifications</Link>
                  </>
                )}
              </p>
              {!own && <AccessForm userId={user.id} role={s.role} status={s.status} canSuspend={admin.permissions.has("verification.suspend")} ready={s.components.every((c) => c.key === "admin_approval" || c.state === "done")} />}
            </div>
          </Card>
        ))}
        {!user.phoneVerifiedAt && user.phone && !own && (
          <Card>
            <CardHeader title="Phone number" description="No text-message service is connected, so a person confirms numbers by calling." />
            <div className="px-5 pb-5">
              <p className="mb-3 text-sm text-ink-700">{user.phone}</p>
              <AdminForm action={confirmPhoneAction} hidden={{ userId: user.id }} submitLabel="Mark as confirmed" confirm="I called this number and spoke to this person." inline />
            </div>
          </Card>
        )}
      </div>
      <Card className="mt-6">
        <CardHeader title="Verification history" description="Every change, newest first. It cannot be edited." />
        <ul className="divide-y divide-ink-100 px-5 pb-5 text-sm">
          {history.length === 0 && <li className="py-2 text-ink-500">No changes yet.</li>}
          {history.map(({ e, actorName }) => (
            <li key={e.id} className="py-2.5">
              <span className="font-medium text-ink-900">
                {ROLE_LABELS[e.role]}: {e.fromStatus ? `${ACCESS_LABELS[e.fromStatus]} → ` : ""}
                {ACCESS_LABELS[e.toStatus]}
              </span>
              <span className="block text-xs text-ink-500">
                {formatDateTime(e.createdAt)} · {actorName ?? "automatic"}
              </span>
              {e.note && <span className="block text-ink-600">{e.note}</span>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
