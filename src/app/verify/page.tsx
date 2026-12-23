import Link from "next/link";
import { Alert, Badge, Card, CardHeader, PageHeader, buttonClass } from "@/components/ui";
import { AppHeader, SiteFooter } from "@/components/shell";
import { VerificationCards } from "@/components/verification";
import { requireUser } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { formatDate, formatDateTime } from "@/lib/time";
import { ROLE_LABELS, verificationState } from "@/server/access";
import { ID_DOCUMENT_TYPES, STATUS_LABELS, identityStatusFor, type IdDocumentType } from "@/server/verification";
import { automaticChecks } from "@/server/identity-checks";
import { activeProvider } from "@/server/services";
import { DeleteFramesButton } from "./delete-frames";
import { PhoneCode } from "./phone-code";
import { VerifyFlow } from "./verify-flow";

export const metadata = { title: "Verification" };
export const dynamic = "force-dynamic";

const TONE = { not_started: "neutral", pending: "neutral", processing: "info", under_review: "info", needs_info: "warning", verified: "success", rejected: "danger", expired: "warning", suspended: "danger" } as const;

export default async function VerifyPage() {
  const user = await requireUser();
  const [{ status, request }, states, frameDays] = await Promise.all([identityStatusFor(user.id), verificationState(user), getSetting("verification.frame_retention_days")]);
  const [auto, sms] = await Promise.all([automaticChecks(), activeProvider("sms")]);
  const outside = [...new Set([auto?.identity, auto?.liveness].filter((x): x is string => !!x))].map((k) => (k === "aws" ? "Amazon Web Services" : "Dojah"));
  const waiting = status === "under_review" || status === "processing";
  // A role can use this form when its document or camera check is still open.
  const roles = states
    .filter((s) => !s.approved && s.status !== "suspended" && s.components.some((c) => (c.key === "identity" || c.key === "liveness") && c.state !== "done" && c.state !== "review"))
    .map((s) => ({ value: s.role, label: ROLE_LABELS[s.role], camera: s.components.some((c) => c.key === "liveness") }));
  const canStart = !waiting && status !== "suspended" && roles.length > 0;
  const needsQualification = states.find((s) => s.role === "tutor")?.components.find((c) => c.key === "qualification" && (c.state === "todo" || c.state === "problem"));

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <PageHeader title="Verification" description="You can look around with a basic account. Verification unlocks booking, messaging, teaching and selling, and keeps everyone safe." />
        <VerificationCards states={states} className="mb-6" />
        {sms && user.phone && !user.phoneVerifiedAt && states.some((s) => s.components.some((c) => c.key === "phone")) && <PhoneCode phone={user.phone} />}
        {needsQualification && (
          <Card className="mb-6">
            <CardHeader title="Add your qualification" description="Tutors need at least one degree, certificate or licence checked by our team." />
            <div className="px-5 pb-5">
              <Link href="/tutor/profile#qualifications" className={buttonClass("outline", "sm")}>
                Add a qualification
              </Link>
            </div>
          </Card>
        )}
        {request && (
          <Card className="mb-6">
            <CardHeader title="Your last identity submission" action={<Badge tone={TONE[status]}>{STATUS_LABELS[status]}</Badge>} />
            <div className="space-y-2 px-5 pb-5 text-sm text-ink-700">
              {request.submittedAt && (
                <p>
                  Sent {formatDateTime(request.submittedAt)}
                  {request.documentType ? ` with your ${ID_DOCUMENT_TYPES[request.documentType as IdDocumentType] ?? request.documentType} ending ${request.documentNumberLast4}` : ""}.
                </p>
              )}
              {status === "verified" && request.expiresAt && <p>Valid until {formatDate(request.expiresAt)}.</p>}
              {request.reviewNote && status !== "verified" && (
                <Alert tone={status === "needs_info" ? "warning" : "danger"} title="Note from our reviewer">
                  {request.reviewNote}
                </Alert>
              )}
              {request.frameDocIds.length > 0 && !waiting && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-3">
                  <p className="text-ink-600">Your camera pictures are deleted {frameDays} days after the decision.</p>
                  <DeleteFramesButton />
                </div>
              )}
            </div>
          </Card>
        )}
        {canStart && (
          <Card>
            <CardHeader title={request ? "Send a new submission" : "Identity check"} description="It takes about 3 minutes. Use a phone or a computer with a camera." />
            <div className="px-5 pb-5">
              <VerifyFlow roles={roles} outside={outside} providerCamera={auto?.liveness === "aws"} />
            </div>
          </Card>
        )}
        <p className="mt-6 text-xs text-ink-500">
          Learners under 18 never do this check and we never ask a child for a face picture. A parent or guardian verifies themselves, gives consent for the learner, and can upload proof of guardianship from{" "}
          <Link href="/dashboard/learners" className="font-semibold text-brand-600 hover:underline">
            Learners &amp; wards
          </Link>
          . How we handle this data is in the{" "}
          <Link href="/privacy" className="font-semibold text-brand-600 hover:underline">
            privacy notice
          </Link>
          .
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
