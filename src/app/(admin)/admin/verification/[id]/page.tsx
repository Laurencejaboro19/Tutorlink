import Link from "next/link";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime } from "@/lib/time";
import { auditTrailFor } from "@/server/admin";
import { ID_DOCUMENT_TYPES, STATUS_LABELS, STEP_LABELS, verificationCase, type CaptureCheck, type ChallengeStep, type IdDocumentType } from "@/server/verification";
import { AuditTrail, DL } from "../../_components/table";
import { DecisionForm, RevealNumber } from "./case-forms";

export const metadata = { title: "Verification case · Admin" };
export const dynamic = "force-dynamic";

const KIND_LABEL = { identity: "Identity check", guardianship: "Guardianship evidence", learner_age: "Learner age evidence" } as const;

export default async function VerificationCasePage({ params }: PageProps<"/admin/verification/[id]">) {
  const admin = await requireAdmin("verification.review");
  const { id } = await params;
  const c = await verificationCase(admin, id);
  const r = c.request;
  const checks = (Array.isArray(r.captureChecks) ? r.captureChecks : []) as CaptureCheck[];
  const steps = r.challengeSteps ?? [];
  const open = ["under_review", "processing", "needs_info"].includes(r.status);
  const own = r.userId === admin.id;
  const trail = await auditTrailFor("verification", r.id);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/verification" className="text-brand-600 hover:underline">
          ← Verification queue
        </Link>
      </p>
      <PageHeader title={`${KIND_LABEL[r.kind]}: ${c.user?.fullName ?? "Unknown"}`} description={c.user?.email} action={<Badge tone={r.status === "verified" ? "success" : r.status === "rejected" ? "danger" : "info"}>{STATUS_LABELS[r.status]}</Badge>} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {r.kind === "identity" && (
            <Card>
              <CardHeader title="Camera pictures" description={r.evidencePurgedAt ? `Deleted ${formatDateTime(r.evidencePurgedAt)} under the 30-day rule.` : "Taken in this order. Check it is the same live person, moving as asked, and the same face as the document."} />
              <div className="grid grid-cols-2 gap-3 px-5 pb-5 sm:grid-cols-4">
                {r.frameDocIds.map((docId, i) => {
                  const chk = checks[i];
                  return (
                    <figure key={docId} className="space-y-1">
                      <a href={`/api/documents/${docId}`} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/documents/${docId}`} alt={`Frame ${i + 1}`} className="aspect-[4/3] w-full rounded object-cover" />
                      </a>
                      <figcaption className="text-xs text-ink-600">
                        {i + 1}. {STEP_LABELS[steps[i] as ChallengeStep] ?? steps[i]}
                        {chk && (
                          <span className="block text-ink-500">
                            light {chk.brightness}, sharpness {chk.sharpness}
                            {chk.faceInOval === null ? "" : chk.faceInOval ? ", face centred" : ", face not centred"}
                          </span>
                        )}
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            </Card>
          )}
          <Card>
            <CardHeader title={r.kind === "identity" ? "Identity document" : "Evidence"} />
            <div className="px-5 pb-5">
              <DL
                items={[
                  ...(r.documentType ? [{ label: "Type", value: ID_DOCUMENT_TYPES[r.documentType as IdDocumentType] ?? r.documentType }] : []),
                  ...(r.documentNumberLast4 ? [{ label: "Number", value: <RevealNumber id={r.id} last4={r.documentNumberLast4} /> }] : []),
                  { label: "File", value: r.documentDocId ? <a className="text-brand-600 hover:underline" href={`/api/documents/${r.documentDocId}`} target="_blank" rel="noreferrer">Open document</a> : "None" },
                  ...(c.learner ? [{ label: "Learner", value: `${c.learner.fullName}${c.learner.dateOfBirth ? `, born ${c.learner.dateOfBirth}` : ""}` }] : []),
                  { label: "Checked by", value: r.provider === "manual" || !r.provider ? "Human review (no provider connected)" : r.provider },
                  { label: "Submitted", value: r.submittedAt ? formatDateTime(r.submittedAt) : "—" },
                  ...(r.decidedAt ? [{ label: "Decided", value: formatDateTime(r.decidedAt) }] : []),
                  ...(r.reviewNote ? [{ label: "Note", value: r.reviewNote }] : []),
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="History" />
            <div className="px-5 pb-5 text-sm">
              <ul className="space-y-1">
                {c.history.map((h) => (
                  <li key={h.id}>
                    {h.submittedAt ? formatDateTime(h.submittedAt) : "—"} · {KIND_LABEL[h.kind]} · {STATUS_LABELS[h.status]}
                    {h.id === r.id ? " (this case)" : ""}
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                <AuditTrail rows={trail} />
              </div>
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Person" />
            <div className="px-5 pb-5 text-sm">
              <DL
                items={[
                  { label: "Name", value: c.user ? <Link className="text-brand-600 hover:underline" href={`/admin/users/${c.user.id}`}>{c.user.fullName}</Link> : "—" },
                  { label: "Phone", value: c.user?.phone ?? "—" },
                  { label: "Joined", value: c.user ? formatDateTime(c.user.createdAt) : "—" },
                  { label: "Verifying as", value: r.roleContext },
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Decision" />
            <div className="px-5 pb-5">
              {own ? (
                <Alert tone="warning">This is your own case. Another reviewer must decide it.</Alert>
              ) : open || r.status === "verified" ? (
                <DecisionForm id={r.id} canSuspendOnly={!open} />
              ) : (
                <p className="text-sm text-ink-600">This case is closed.</p>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
