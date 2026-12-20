import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { AppHeader, SiteFooter } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/time";
import { ID_DOCUMENT_TYPES, STATUS_LABELS, identityStatusFor, type IdDocumentType } from "@/server/verification";
import { VerifyFlow } from "./verify-flow";

export const metadata = { title: "Verify your identity" };
export const dynamic = "force-dynamic";

const TONE = { not_started: "neutral", pending: "neutral", processing: "info", under_review: "info", needs_info: "warning", verified: "success", rejected: "danger", expired: "warning", suspended: "danger" } as const;

export default async function VerifyPage() {
  const user = await requireUser();
  const { status, request } = await identityStatusFor(user.id);
  const roles = [
    ...(user.isTutor ? [{ value: "tutor" as const, label: "Tutor" }] : []),
    ...(user.isGuardian ? [{ value: "guardian" as const, label: "Parent or guardian" }] : []),
    ...(user.isStudent ? [{ value: "student" as const, label: "Adult student" }] : []),
  ];
  const canStart = ["not_started", "needs_info", "rejected", "expired"].includes(status);

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <PageHeader title="Verify your identity" description="A verified badge tells families and tutors that a real, checked person is behind your profile." />
        <Card className="mb-6">
          <CardHeader title="Your status" action={<Badge tone={TONE[status]}>{STATUS_LABELS[status]}</Badge>} />
          <div className="space-y-2 px-5 pb-5 text-sm text-ink-700">
            {request?.submittedAt && (
              <p>
                Last submitted {formatDateTime(request.submittedAt)}
                {request.documentType ? ` with your ${ID_DOCUMENT_TYPES[request.documentType as IdDocumentType] ?? request.documentType} ending ${request.documentNumberLast4}` : ""}.
              </p>
            )}
            {status === "verified" && request?.expiresAt && <p>Valid until {formatDateTime(request.expiresAt)}.</p>}
            {request?.reviewNote && status !== "verified" && <Alert tone={status === "needs_info" ? "warning" : "danger"} title="Note from our reviewer">{request.reviewNote}</Alert>}
            {(status === "under_review" || status === "processing") && <p>We are reviewing your submission. You will get a notification when it is decided.</p>}
          </div>
        </Card>
        {canStart && (
          <Card>
            <CardHeader title={status === "not_started" ? "Start your check" : "Submit again"} description="It takes about 3 minutes. Use a phone or a computer with a camera." />
            <div className="px-5 pb-5">
              {roles.length ? <VerifyFlow roles={roles} /> : <Alert tone="info">Finish setting up your account first.</Alert>}
            </div>
          </Card>
        )}
        <p className="mt-6 text-xs text-ink-500">
          Learners under 18 do not do this check. A parent or guardian verifies themselves and can upload proof of guardianship from Learners &amp; wards.
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
