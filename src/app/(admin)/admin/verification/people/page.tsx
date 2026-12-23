import Link from "next/link";
import { Badge, EmptyState, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { ACCESS_LABELS, ACCESS_TONES, ROLE_LABELS, VERIFY_ROLES, effectiveStatus, type AccessStatus } from "@/server/access";
import { listAccess } from "@/server/verification-admin";
import { FilterBar, FilterField, FilterInput, FilterSelect, str, TableWrap, When } from "../../_components/table";

export const metadata = { title: "Verified access · Admin" };
export const dynamic = "force-dynamic";

export default async function AccessPeoplePage({ searchParams }: PageProps<"/admin/verification/people">) {
  const admin = await requireAdmin("verification.review");
  const sp = await searchParams;
  const [status, role, q] = [str(sp, "status"), str(sp, "role"), str(sp, "q")];
  const { rows, counts } = await listAccess(admin, { status, role, q });
  const n = (s: AccessStatus) => counts.filter((c) => c.status === s).reduce((a, c) => a + c.n, 0);
  return (
    <>
      <PageHeader title="Verified access" description="One line per person and role. This is what decides who can book, teach, message and sell." />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label="Waiting for us" value={n("under_review")} tone={n("under_review") ? "brand" : undefined} />
        <Stat label="Waiting on the person" value={n("needs_info") + n("pending")} />
        <Stat label="Approved" value={n("approved")} tone="success" />
        <Stat label="Suspended or expired" value={n("suspended") + n("expired")} />
      </div>
      <FilterBar action="/admin/verification/people">
        <FilterField label="Status" name="status">
          <FilterSelect name="status" value={status} allLabel="In progress" options={Object.entries(ACCESS_LABELS).map(([value, label]) => ({ value, label }))} />
        </FilterField>
        <FilterField label="Role" name="role">
          <FilterSelect name="role" value={role} options={VERIFY_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
        </FilterField>
        <FilterField label="Name or email" name="q">
          <FilterInput name="q" value={q} />
        </FilterField>
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title="Nobody here" description="No people match this filter." />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              <th>Status</th>
              <th>Since</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const s = effectiveStatus(r);
              return (
                <tr key={r.id}>
                  <td>
                    <Link href={`/admin/verification/people/${r.userId}`} className="font-semibold text-brand-600 hover:underline">
                      {r.name}
                    </Link>
                    <div className="text-xs text-ink-500">{r.email}</div>
                  </td>
                  <td>{ROLE_LABELS[r.role]}</td>
                  <td>
                    <Badge tone={ACCESS_TONES[s]}>{ACCESS_LABELS[s]}</Badge>
                  </td>
                  <td>
                    <When d={r.updatedAt} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
