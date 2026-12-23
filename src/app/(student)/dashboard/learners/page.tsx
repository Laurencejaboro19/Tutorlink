import Link from "next/link";
import { Alert, Badge, Card, CardHeader, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { RELATIONSHIP_LABELS, getSelfLearner, listWards, pendingGuardianInvites, type Relationship } from "@/server/learners";
import { listEducationLevels, listSubjects } from "@/server/reference";
import { identityStatusFor, STATUS_LABELS } from "@/server/verification";
import { GUARDIAN_CONSENT_TEXT } from "@/server/access";
import { AddWardForm, ClosureForm, ConsentForm, EditWardForm, EvidenceForm, InviteAnswer, InviteGuardianForm, RemoveGuardianButton, SelfLearnerForm } from "./learner-forms";

export const metadata = { title: "Learners & wards" };
export const dynamic = "force-dynamic";

const AUTHORITY_TONE = { pending: "warning", verified: "success", rejected: "danger" } as const;
const AUTHORITY_LABEL = { pending: "Guardianship not yet checked", verified: "Guardianship verified", rejected: "Guardianship evidence rejected" } as const;
const AGE_LABEL = { declared: "Age declared", document_submitted: "Age evidence under review", document_verified: "Age verified" } as const;

export default async function LearnersPage() {
  const user = await requireStudent();
  const [wards, invites, self, levels, subjects, idv] = await Promise.all([listWards(user.id), pendingGuardianInvites(user.id), getSelfLearner(user.id), listEducationLevels(), listSubjects(), identityStatusFor(user.id)]);
  const courses = subjects.map((s) => ({ id: s.id, name: s.name, category: s.category ?? "Other" }));
  const lv = levels.map((l) => ({ id: l.id, name: l.name }));

  return (
    <>
      <PageHeader
        title="Learners & wards"
        description="Your own learning profile, and the children or wards you arrange tutoring for."
        action={
          <Link href="/tutors" className={buttonClass("primary", "sm")}>
            Find a tutor
          </Link>
        }
      />

      {invites.length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Guardian invitations" description="Accept only if you know this family. You will see the learner's profile and their bookings." />
          <ul className="divide-y divide-ink-100 px-5 pb-4">
            {invites.map((i) => (
              <li key={i.learnerId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="text-sm text-ink-700">
                  <strong className="text-ink-900">{i.invitedByName ?? "A guardian"}</strong> invited you to help manage <strong className="text-ink-900">{i.learnerName}</strong> as {RELATIONSHIP_LABELS[i.relationship as Relationship]?.toLowerCase() ?? "guardian"}.
                </span>
                <InviteAnswer learnerId={i.learnerId} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Alert tone="info" title="How we protect children" className="mb-6">
        A child never gets their own login here. Tutors message and book through you, and we never ask a child for a selfie or an ID card. Only you, any co-guardian you invite, and our verification team can see a learner&apos;s details.
      </Alert>

      <section aria-labelledby="wards-h" className="space-y-4">
        <h2 id="wards-h" className="text-lg font-semibold text-ink-900">
          Children and wards
        </h2>
        {wards.length === 0 && <EmptyState title="No learners yet" description="Add a child or ward to book tutors for them and follow their sessions." />}
        {wards.map((w) => (
          <Card key={w.id} className="tl-card-hover">
            <CardHeader
              title={w.fullName}
              description={[w.levelLabel, w.age !== null ? `${w.age} years old` : null, w.schoolName].filter(Boolean).join(" · ") || "No class or school added yet"}
              action={w.status === "closure_requested" ? <Badge tone="warning">Closure requested</Badge> : <Badge tone={AUTHORITY_TONE[w.authority]}>{AUTHORITY_LABEL[w.authority]}</Badge>}
            />
            <div className="space-y-3 px-5 pb-5 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge tone={w.ageEvidence === "document_verified" ? "success" : "neutral"}>{AGE_LABEL[w.ageEvidence]}</Badge>
                <Badge tone="neutral">You: {RELATIONSHIP_LABELS[w.relationship as Relationship] ?? w.relationship}{w.isPrimary ? " (primary)" : ""}</Badge>
                {w.guardians.map((g) => (
                  <Badge key={g.guardianId} tone={g.accepted ? "teal" : "neutral"}>
                    {g.name} {g.accepted ? "" : "(invited)"}
                  </Badge>
                ))}
              </div>
              {w.goals && <p className="text-ink-600">Goals: {w.goals}</p>}
              <div className={`rounded-[var(--radius-md)] border p-3 ${w.consented ? "border-ink-200" : "border-warning-200 bg-warning-100"}`}>
                <p className="font-medium text-ink-800">{w.consented ? "Guardian consent is recorded" : "Your consent is needed before booking"}</p>
                <div className="mt-2">
                  <ConsentForm learnerId={w.id} given={w.consentedByMe} text={GUARDIAN_CONSENT_TEXT} />
                </div>
              </div>
              <details className="rounded-[var(--radius-md)] border border-ink-200 p-3">
                <summary className="cursor-pointer font-medium text-ink-800">Edit details</summary>
                <div className="mt-3">
                  <EditWardForm v={{ ...w, preferredSubjectIds: w.preferredSubjectIds }} levels={lv} courses={courses} />
                </div>
              </details>
              <details className="rounded-[var(--radius-md)] border border-ink-200 p-3">
                <summary className="cursor-pointer font-medium text-ink-800">Proof of guardianship and age</summary>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {w.authority !== "verified" && <EvidenceForm learnerId={w.id} kind="guardianship" />}
                  {w.ageEvidence !== "document_verified" && <EvidenceForm learnerId={w.id} kind="age" />}
                  {w.authority === "verified" && w.ageEvidence === "document_verified" && <p className="text-ink-600">Everything is verified for this learner.</p>}
                </div>
              </details>
              <details className="rounded-[var(--radius-md)] border border-ink-200 p-3">
                <summary className="cursor-pointer font-medium text-ink-800">Other guardians</summary>
                <div className="mt-3 space-y-3">
                  {w.isPrimary ? <InviteGuardianForm learnerId={w.id} /> : <p className="text-ink-600">The primary guardian can invite or remove guardians.</p>}
                  {w.isPrimary &&
                    w.guardians.map((g) => (
                      <div key={g.guardianId} className="flex items-center justify-between gap-2">
                        <span>{g.name}</span>
                        <RemoveGuardianButton learnerId={w.id} guardianId={g.guardianId} label={g.accepted ? "Remove" : "Cancel invitation"} />
                      </div>
                    ))}
                  {w.guardians.some((g) => g.accepted) && <RemoveGuardianButton learnerId={w.id} guardianId={user.id} label="Stop being this learner's guardian" />}
                </div>
              </details>
              <details className="rounded-[var(--radius-md)] border border-ink-200 p-3">
                <summary className="cursor-pointer font-medium text-ink-800">Close this profile</summary>
                <div className="mt-3">
                  <ClosureForm learnerId={w.id} requested={w.status === "closure_requested"} />
                </div>
              </details>
            </div>
          </Card>
        ))}
        <Card>
          <details>
            <summary className="cursor-pointer px-5 py-4 font-semibold text-brand-700">+ Add a child or ward</summary>
            <div className="px-5 pb-5">
              <AddWardForm levels={lv} courses={courses} consentText={GUARDIAN_CONSENT_TEXT} />
            </div>
          </details>
        </Card>
      </section>

      <section aria-labelledby="self-h" className="mt-8">
        <Card>
          <CardHeader
            title={<span id="self-h">Your own learning profile</span>}
            description="For learners aged 18 and over. Tutors see your level, institution and goals when you book."
            action={<Badge tone={idv.status === "verified" ? "success" : "neutral"}>Identity: {STATUS_LABELS[idv.status]}</Badge>}
          />
          <div className="px-5 pb-5">
            <SelfLearnerForm v={self ?? { fullName: user.fullName }} levels={lv} courses={courses} />
            {idv.status !== "verified" && (
              <p className="mt-4 text-sm text-ink-600">
                <Link href="/verify" className="font-semibold text-brand-600 hover:underline">Verify your identity</Link> to message and book tutors.
              </p>
            )}
          </div>
        </Card>
      </section>
    </>
  );
}
