import Link from "next/link";
import { Alert, Badge, EmptyState, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { identityProviderStatus } from "@/server/identity-provider";
import { closureRequests } from "@/server/learners";
import { closeLearnerAction } from "@/server/verification-actions";
import { AdminForm } from "../_components/forms";
import { QUEUE_FILTERS, STATUS_LABELS, verificationQueue, type VerificationStatus } from "@/server/verification";
import { FilterBar, FilterField, FilterSelect, str, TableWrap, When } from "../_components/table";

export const metadata = { title: "Verification queue · Admin" };
export const dynamic = "force-dynamic";

const KIND_LABEL = { identity: "Identity", guardianship: "Guardianship", learner_age: "Learner age" } as const;
const TONE: Record<VerificationStatus, "neutral" | "info" | "warning" | "success" | "danger"> = { not_started: "neutral", pending: "neutral", processing: "info", under_review: "info", needs_info: "warning", verified: "success", rejected: "danger", expired: "warning", suspended: "danger" };

export default async function VerificationQueuePage({ searchParams }: PageProps<"/admin/verification">) {
  const admin = await requireAdmin("verification.review");
  const sp = await searchParams;
  const rawFilter = str(sp, "status");
  const filter = (QUEUE_FILTERS as readonly string[]).includes(rawFilter ?? "") ? (rawFilter as (typeof QUEUE_FILTERS)[number]) : "open";
  const kind = str(sp, "kind");
  const { rows, counts } = await verificationQueue(admin, filter, kind);
  const provider = identityProviderStatus();
  const closures = admin.permissions.has("users.moderate") ? await closureRequests() : [];
  return (
    <>
      <PageHeader title="Verification queue" description="Identity checks, guardianship proof and learner age evidence. Oldest first." />
      {!provider.automated && (
        <Alert tone="info" className="mb-4" title="Every case here is a human decision">
          No automated identity or liveness provider is connected, so nothing is checked against NIMC or a face-matching service. Compare the camera pictures with the document photo and number yourself, and only approve when you are confident.
        </Alert>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label="Under review" value={counts.under_review ?? 0} tone={(counts.under_review ?? 0) > 0 ? "brand" : undefined} />
        <Stat label="Waiting on the person" value={counts.needs_info ?? 0} />
        <Stat label="Verified" value={counts.verified ?? 0} tone="success" />
        <Stat label="Rejected" value={counts.rejected ?? 0} />
      </div>
      <FilterBar action="/admin/verification">
        <FilterField label="Status" name="status">
          <FilterSelect
            name="status"
            value={filter === "open" ? undefined : filter}
            allLabel="Open (under review + needs info)"
            options={QUEUE_FILTERS.filter((f) => f !== "open").map((f) => ({ value: f, label: f === "all" ? "Everything" : STATUS_LABELS[f as VerificationStatus] }))}
          />
        </FilterField>
        <FilterField label="Type" name="kind">
          <FilterSelect name="kind" value={kind} options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} />
        </FilterField>
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title="Nothing waiting" description="No cases match this filter." />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Person</th>
              <th>Type</th>
              <th>Status</th>
              <th>Submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/admin/verification/${r.id}`} className="font-semibold text-brand-600 hover:underline">
                    {r.userName}
                  </Link>
                  <div className="text-xs text-ink-500">{r.userEmail}</div>
                </td>
                <td>
                  {KIND_LABEL[r.kind]} <span className="text-xs text-ink-500">({r.roleContext}{r.learnerName ? ` · for ${r.learnerName}` : ""})</span>
                </td>
                <td>
                  <Badge tone={TONE[r.status]}>{STATUS_LABELS[r.status]}</Badge>
                </td>
                <td>
                  <When d={r.submittedAt} />
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      {closures.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg font-semibold text-ink-900">Learner profile closure requests</h2>
          <TableWrap>
            <thead>
              <tr>
                <th>Learner</th>
                <th>Requested by</th>
                <th>Since</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {closures.map((c) => (
                <tr key={c.id}>
                  <td>{c.fullName}</td>
                  <td>
                    <Link href={`/admin/users/${c.createdBy}`} className="text-brand-600 hover:underline">
                      {c.guardianName}
                    </Link>
                    <div className="text-xs text-ink-500">{c.guardianEmail}</div>
                  </td>
                  <td>
                    <When d={c.updatedAt} />
                  </td>
                  <td>
                    <AdminForm action={closeLearnerAction} hidden={{ learnerId: c.id }} submitLabel="Close profile" variant="danger" confirm="I have confirmed this with the guardian." inline />
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </section>
      )}
    </>
  );
}
