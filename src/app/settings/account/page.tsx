import Link from "next/link";
import { roleSummary } from "@/components/shell";
import { Alert, Badge, ButtonLink, Card, CardHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { ROLE_LABELS, verificationState } from "@/server/access";
import { DELETION_WAIT_DAYS, leavingCheck } from "@/server/my-account";
import { getActivePlan } from "@/server/plans";
import { Fact, SettingsHeader } from "../parts";
import { AddRole, CloseForm, DataForm, PauseForm } from "./account-forms";

export const metadata = { title: "Account" };
export const dynamic = "force-dynamic";

export default async function AccountSettingsPage({ searchParams }: PageProps<"/settings/account">) {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  const { need } = await searchParams;
  const [leaving, plan, checks] = await Promise.all([leavingCheck(user), user.isTutor ? getActivePlan(user.id) : null, verificationState(user)]);
  const ready = user.onboardingStep === "complete";
  return (
    <>
      <SettingsHeader title="Account" />
      <div className="space-y-6">
        {need === "student" && !user.isStudent && <Alert title="That page is for learners">Add learning to this account below, and it opens.</Alert>}
        {need === "tutor" && !user.isTutor && <Alert title="That page is for tutors">Add teaching to this account below, and it opens.</Alert>}
        <Card>
          <CardHeader title="About this account" />
          <dl className="px-5 pb-4">
            <Fact label="Status">{ready ? <Badge tone="success">Active</Badge> : <Badge tone="warning">Sign-up not finished</Badge>}</Fact>
            <Fact label="Joined">{formatDate(user.createdAt)}</Fact>
            <Fact label="Email">
              {user.email} {user.emailVerifiedAt ? <Badge tone="success">Confirmed</Badge> : <Badge tone="warning">Not confirmed</Badge>}
            </Fact>
            <Fact label="Used as">{roleSummary(user)}</Fact>
            {checks.map((c) => (
              <Fact key={c.role} label={`${ROLE_LABELS[c.role]} verification`}>
                {c.approved ? <Badge tone="success">Approved</Badge> : <Badge>Not approved yet</Badge>}{" "}
                <Link href="/verify" className="font-semibold text-brand-600 hover:underline">
                  Open
                </Link>
              </Fact>
            ))}
            {plan && (
              <Fact label="Tutor plan">
                {plan.plan.name}
                {plan.subscription && plan.plan.code !== "free" && `, until ${formatDate(plan.subscription.endsAt)}`}{" "}
                <Link href="/tutor/subscription" className="font-semibold text-brand-600 hover:underline">
                  See plans
                </Link>
              </Fact>
            )}
          </dl>
        </Card>

        {ready && (!user.isStudent || !user.isTutor) && (
          <Card id="roles" className="scroll-mt-20">
            <CardHeader title={user.isTutor || !user.isStudent ? "Learn on TutorLink too" : "Teach on TutorLink too"} description={user.isStudent ? "Teaching opens after our team checks your identity and qualifications." : "Book tutors, take daily challenges and keep a streak with this same account."} />
            <div className="px-5 pb-5">
              <AddRole role={user.isStudent ? "tutor" : "student"} />
            </div>
          </Card>
        )}

        <Card id="data" className="scroll-mt-20">
          <CardHeader title="A copy of your data" description="One file with your details, sessions, payments, messages and learning record. Passwords, document numbers and what other people wrote are left out." />
          <DataForm />
        </Card>

        <Card id="pause" className="scroll-mt-20">
          <CardHeader title="Pause your account" description="Nobody can find, book or message you, and we stop reminders. Nothing is erased. Sign in whenever you want to come back." />
          <div className="px-5 pb-5">{leaving.blockers.length ? <Blocked list={leaving.blockers} /> : <PauseForm />}</div>
        </Card>

        <Card id="close" className="scroll-mt-20 border-danger-200">
          <CardHeader title="Delete your account" description={`It closes at once and is erased after ${DELETION_WAIT_DAYS} days. If you sign in before then, it is kept.`} />
          <div className="space-y-5 px-5 pb-5 text-sm text-ink-700">
            <ul className="list-disc space-y-1 pl-5">
              <li>Your name, contact details, photos and profile are erased, and nobody can undo that.</li>
              {leaving.losses.map((l) => (
                <li key={l} className="font-medium text-ink-900">
                  {l}
                </li>
              ))}
              <li>Records of bookings, payments and refunds are kept for up to 7 years without your name, because the law asks for it.</li>
            </ul>
            {leaving.deletionBlockers.length ? <Blocked list={leaving.deletionBlockers} /> : <CloseForm />}
          </div>
        </Card>
      </div>
    </>
  );
}

function Blocked({ list }: { list: string[] }) {
  return (
    <Alert tone="warning" title="You cannot do this yet">
      <ul className="mt-1 list-disc pl-5">
        {list.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <ButtonLink href="/support?about=account" variant="outline" size="sm" className="mt-3">
        Ask our team for help
      </ButtonLink>
    </Alert>
  );
}
