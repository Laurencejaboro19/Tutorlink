import Link from "next/link";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { orNotFound } from "@/lib/or-not-found";
import { formatDateTime } from "@/lib/time";
import { auditTrailFor } from "@/server/admin";
import { ID_DOCUMENT_TYPES, STATUS_LABELS, STEP_LABELS, verificationCase, type CaptureCheck, type ChallengeStep, type IdDocumentType } from "@/server/verification";
import type { LivenessEvidence } from "@/server/liveness";
import type { AutoChecks } from "@/server/identity-checks";
import { AuditTrail, DL } from "../../_components/table";
import { DecisionForm, RevealNumber } from "./case-forms";

export const metadata = { title: "Verification case · Admin" };
export const dynamic = "force-dynamic";

const KIND_LABEL = { identity: "Identity check", guardianship: "Guardianship evidence", learner_age: "Learner age evidence" } as const;

export default async function VerificationCasePage({ params }: PageProps<"/admin/verification/[id]">) {
  const admin = await requireAdmin("verification.review");
  const { id } = await params;
  const c = await orNotFound(verificationCase(admin, id));
  const r = c.request;
  const checks = (Array.isArray(r.captureChecks) ? r.captureChecks : []) as CaptureCheck[];
  const steps = r.challengeSteps ?? [];
  const live = r.livenessEvidence as LivenessEvidence | null;
  const camera = r.livenessStatus === "captured";
  const canSuspend = admin.permissions.has("verification.suspend");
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
          {c.sameNumber.length > 0 && (
            <Alert tone="danger" title="This document number is on another account">
              {c.sameNumber.map((u) => (
                <Link key={u.id} href={`/admin/users/${u.id}`} className="mr-3 font-semibold underline">
                  {u.fullName}
                </Link>
              ))}
              Find out why before you decide.
            </Alert>
          )}
          {r.kind === "identity" && r.livenessStatus !== "not_run" && (
            <Card>
              <CardHeader title="Camera pictures" description={r.evidencePurgedAt ? `Deleted ${formatDateTime(r.evidencePurgedAt)} under the retention rule.` : "Taken in this order. Check it is the same live person, moving as asked, and the same face as the document."} />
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
              {live && (
                <div className="border-t border-ink-100 px-5 py-4 text-sm text-ink-700">
                  <p className="font-medium text-ink-900">{live.engine === "mediapipe" ? "Face tracker report" : "Simple pictures (no tracker)"}</p>
                  {live.engine === "mediapipe" && (
                    <p className="mt-1">
                      {live.steps.filter((s) => s.auto).length} of {live.steps.length} movements seen automatically in {Math.round(live.totalMs / 1000)} s
                      {live.depthSignal !== null ? `, face shape signal ${Math.round(live.depthSignal * 100)}%` : ""}.
                    </p>
                  )}
                  {live.flags.length > 0 ? (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-warning-600">
                      {live.flags.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-ink-500">Nothing unusual reported.</p>
                  )}
                  <p className="mt-2 text-xs text-ink-500">This comes from the person&apos;s own device, so treat it as a hint and not as proof.</p>
                </div>
              )}
            </Card>
          )}
          {r.providerResult ? <AutoResults checks={r.providerResult as AutoChecks} /> : null}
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
                  { label: "All their checks", value: <Link className="text-brand-600 hover:underline" href={`/admin/verification/people/${r.userId}`}>Open full verification</Link> },
                  ...(r.consentAt ? [{ label: "Consent", value: `Given ${formatDateTime(r.consentAt)} (wording ${r.consentVersion})` }] : []),
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Decision" />
            <div className="px-5 pb-5">
              {own ? (
                <Alert tone="warning">This is your own case. Another reviewer must decide it.</Alert>
              ) : open || (r.status === "verified" && canSuspend) ? (
                <DecisionForm id={r.id} canSuspendOnly={!open} camera={camera} canSuspend={canSuspend} identity={r.kind === "identity"} />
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

/** What the outside service answered. It informs the reviewer; only a full set of passes is ever accepted without one. */
function AutoResults({ checks }: { checks: AutoChecks }) {
  const rows = [
    ["Live person", checks.live],
    ["Face against the ID photo", checks.document],
    ["NIN against the national record", checks.record],
  ] as const;
  const nameText = { same: "The name matches the account.", partly: "Only part of the name matches the account.", different: "The name does not match the account." } as const;
  return (
    <Card>
      <CardHeader title="Automatic checks" description={`Run ${formatDateTime(new Date(checks.at))}`} />
      <ul className="divide-y divide-ink-100 text-sm">
        {rows.map(([label, c]) => (
          <li key={label} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
            <span>
              <span className="block font-medium text-ink-900">{label}</span>
              <span className="text-ink-500">{c ? `${c.by}${c.score !== null ? `, score ${c.score} of 100` : ""}. ${c === checks.record ? nameText[checks.record.name] : ""}` : "Not run"}</span>
            </span>
            <Badge tone={!c ? "neutral" : c.passed ? "success" : "warning"}>{!c ? "Not run" : c.passed ? "Passed" : "Look closely"}</Badge>
          </li>
        ))}
      </ul>
      {checks.problems.length > 0 && <ul className="list-disc space-y-1 px-5 pb-5 pl-10 text-sm text-warning-600">{checks.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    </Card>
  );
}
