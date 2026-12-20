import Link from "next/link";
import { Badge, buttonClass, EmptyState, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { listUsers } from "@/server/admin";
import { ADMIN_ROLE_LABELS } from "@/lib/permissions";
import { ROLE_TONE } from "../_components/labels";
import { AdminPagination, FilterBar, FilterField, FilterInput, FilterSelect, pageNum, ResultCount, StatusBadge, str, TableWrap, When } from "../_components/table";

export const metadata = { title: "Users · Admin" };
export const dynamic = "force-dynamic";

export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  await requireAdmin("users.view");
  const sp = await searchParams;
  const f = { q: str(sp, "q"), role: str(sp, "role"), status: str(sp, "status"), plan: str(sp, "plan"), flagged: str(sp, "flagged") };
  const data = await listUsers({ ...f, page: pageNum(sp) });
  return (
    <>
      <PageHeader title="Users" description="Search accounts, inspect activity, and suspend or remove users. Open a user for every action." />
      <FilterBar action="/admin/users">
        <FilterField label="Name, email, phone or user ID" name="q">
          <FilterInput name="q" value={f.q} placeholder="ada@example.com" />
        </FilterField>
        <FilterField label="Account type" name="role">
          <FilterSelect name="role" value={f.role} options={[{ value: "student", label: "Students" }, { value: "tutor", label: "Tutors" }, { value: "guardian", label: "Guardians" }, { value: "admin", label: "Admins" }]} />
        </FilterField>
        <FilterField label="Subscription" name="plan">
          <FilterSelect name="plan" value={f.plan} options={[{ value: "premium", label: "Premium / Premium+" }, { value: "free", label: "Free" }]} />
        </FilterField>
        <FilterField label="Flagged" name="flagged">
          <FilterSelect name="flagged" value={f.flagged} options={[{ value: "1", label: "Flagged only" }]} />
        </FilterField>
        <FilterField label="Status" name="status">
          <FilterSelect name="status" value={f.status} options={[{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }, { value: "deleted", label: "Removed" }]} />
        </FilterField>
      </FilterBar>
      <ResultCount total={data.total} page={data.page} pageCount={data.pageCount} />
      {data.rows.length === 0 ? (
        <EmptyState title="No users match" description="Try a different search or clear the filters." />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>User</th>
              <th>Roles</th>
              <th>Status</th>
              <th>Onboarding</th>
              <th>Joined</th>
              <th>Last seen</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link href={`/admin/users/${u.id}`} className="font-semibold text-brand-600 hover:underline">
                    {u.fullName}
                  </Link>
                  <div className="text-xs text-ink-500">{u.email}</div>
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {u.isStudent && <Badge tone="brand">Student</Badge>}
                    {u.isTutor && <Badge tone="teal">Tutor</Badge>}
                    {u.isGuardian && <Badge tone="info">Guardian</Badge>}
                    {u.adminRole && <Badge tone={ROLE_TONE[u.adminRole] ?? "warning"}>{ADMIN_ROLE_LABELS[u.adminRole]}</Badge>}
                    {u.flaggedAt && <Badge tone="danger">Flagged</Badge>}
                  </div>
                </td>
                <td>
                  <StatusBadge status={u.status} />
                </td>
                <td className="text-ink-600">{u.onboardingStep.replaceAll("_", " ")}</td>
                <td>
                  <When d={u.createdAt} />
                </td>
                <td>
                  <When d={u.lastSeenAt} />
                </td>
                <td className="text-right">
                  {u.status !== "deleted" && (
                    <Link href={`/admin/users/${u.id}#moderation`} className={buttonClass("outline", "sm")}>
                      {u.status === "suspended" ? "Reinstate or remove" : "Suspend or remove"}
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <AdminPagination base="/admin/users" params={f} page={data.page} pageCount={data.pageCount} />
    </>
  );
}
