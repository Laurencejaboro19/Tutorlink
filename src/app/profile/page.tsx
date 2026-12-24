import Link from "next/link";
import { SelfLearnerForm } from "@/app/(student)/dashboard/learners/learner-forms";
import { PhotoEditor } from "@/components/photo-editor";
import { CompletionCard } from "@/components/profile-progress";
import { Alert, Avatar, Badge, ButtonLink, Card, CardHeader, PageHeader } from "@/components/ui";
import { Visibility } from "@/components/visibility";
import { loadAdminPermissions, requireUser } from "@/lib/auth";
import { privacyOf } from "@/lib/privacy";
import { ADMIN_ROLE_LABELS, PERMISSIONS } from "@/lib/permissions";
import { ACCESS_LABELS, ACCESS_TONES, isIdentityChecked, ROLE_LABELS, verificationState } from "@/server/access";
import { getSelfLearner, listWards } from "@/server/learners";
import { lastIdentityDecision, openRequest, profileCompletion } from "@/server/profile";
import { listEducationLevels, listStates, listSubjects, locationLabel } from "@/server/reference";
import { getTutorProfile, VERIFICATION } from "@/server/tutor-profile";
import { EmailForm, LocationForm, PersonalForm, PhoneForm } from "./profile-forms";

export const metadata = { title: "My profile" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  const { shareLearning: sharing, photo } = privacyOf(user);
  const verification = await verificationState(user);
  const [completion, self, locked, waiting, decision, states, location, wards, tutor, levels, subjects, permissions] = await Promise.all([
    profileCompletion(user, verification),
    getSelfLearner(user.id),
    isIdentityChecked(user.id),
    openRequest(user.id, "identity_change"),
    lastIdentityDecision(user.id),
    listStates(),
    locationLabel(user),
    user.isGuardian ? listWards(user.id) : [],
    user.isTutor ? getTutorProfile(user.id) : null,
    listEducationLevels(),
    listSubjects(),
    loadAdminPermissions(user.id, user.adminRole),
  ]);
  const shown = user.displayName ?? user.fullName;
  const roles = [user.isGuardian ? "Parent or guardian" : user.isStudent && "Student", user.isTutor && "Tutor"].filter((r): r is string => !!r);
  const place = location || "Not set yet";

  return (
    <>
      <PageHeader title="My profile" description="Who you are on TutorLink-NG, and who can see it." action={user.isTutor && tutor?.profile?.isListed ? <ButtonLink href={`/tutors/${user.id}`} variant="outline" size="sm">See my public page</ButtonLink> : undefined} />
      <div className="space-y-6">
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar name={shown} src={user.avatarUrl} size={72} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xl font-bold text-ink-900">{shown}</p>
              <p className="text-sm text-ink-600">{place}</p>
              <p className="mt-2 flex flex-wrap gap-2">
                {roles.map((r) => (
                  <Badge key={r} tone="brand">
                    {r}
                  </Badge>
                ))}
                {user.adminRole && <Badge tone="teal">{ADMIN_ROLE_LABELS[user.adminRole]}</Badge>}
              </p>
            </div>
          </div>
          {/* Four different things, kept apart so that none is mistaken for another. */}
          <dl className="mt-5 grid gap-3 border-t border-ink-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="Account">{user.emailVerifiedAt ? <Badge tone="success">Registered</Badge> : <Badge tone="warning">Confirm your email</Badge>}</Fact>
            <Fact label="Profile">
              <Badge tone={completion.percent === 100 ? "success" : "neutral"}>{completion.percent}% filled in</Badge>
            </Fact>
            <Fact label="Identity">{locked ? <Badge tone="success">Checked by our team</Badge> : <Badge tone="neutral">Not checked yet</Badge>}</Fact>
            <Fact label="Approval">
              {verification.length === 0 && !user.adminRole && <Badge tone="neutral">Nothing yet</Badge>}
              {verification.map((v) => (
                <Badge key={v.role} tone={ACCESS_TONES[v.status]}>
                  {ROLE_LABELS[v.role]}: {ACCESS_LABELS[v.status].toLowerCase()}
                </Badge>
              ))}
              {user.adminRole && <Badge tone="success">Admin work</Badge>}
            </Fact>
          </dl>
        </Card>

        <CompletionCard c={completion} />

        <Card id="photo" className="scroll-mt-20">
          <CardHeader title="Photo" description="Shown beside your name." action={<Visibility kind={photo === "everyone" ? "public" : "shared"} />} />
          <div className="px-5 pb-5">
            <PhotoEditor name={shown} avatarUrl={user.avatarUrl} />
          </div>
        </Card>

        <Card id="personal" className="scroll-mt-20">
          <CardHeader title="Personal details" />
          <div className="px-5 pb-5">
            {!waiting && decision?.status === "declined" && (
              <Alert tone="warning" title="We could not make your last correction" className="mb-4">
                {decision.decisionNote}
              </Alert>
            )}
            <PersonalForm v={{ fullName: user.fullName, displayName: user.displayName ?? user.fullName.split(" ")[0], dateOfBirth: self?.dateOfBirth ?? "" }} locked={locked} waiting={waiting?.details ?? null} />
          </div>
        </Card>

        <Card id="contact" className="scroll-mt-20">
          <CardHeader title="Contact details" description="Your phone number is shown to the other person only after a booking is confirmed." action={<Visibility kind="shared" />} />
          <div className="space-y-6 px-5 pb-5">
            <EmailForm email={user.email} confirmed={!!user.emailVerifiedAt} pending={user.pendingEmail} />
            <div className="border-t border-ink-100 pt-5">
              <PhoneForm phone={user.phone} confirmed={!!user.phoneVerifiedAt} />
            </div>
          </div>
        </Card>

        <Card id="location" className="scroll-mt-20">
          <CardHeader title="Location" description={`Now: ${place}`} action={user.isTutor ? <Visibility kind="public" label="State and area: public" /> : <Visibility kind="private" />} />
          <div className="px-5 pb-5">
            <LocationForm states={states} initial={{ stateId: user.stateId, lgaId: user.lgaId, cityId: user.cityId }} />
          </div>
        </Card>

        {user.isGuardian && (
          <Card id="children" className="scroll-mt-20">
            <CardHeader title="Children and wards" description="Only you, any co-guardian you invite, and our verification team see these." action={<Visibility kind="private" />} />
            <div className="px-5 pb-5">
              {wards.length === 0 && <p className="mb-4 text-sm text-ink-600">No child added yet.</p>}
              <ul className="mb-4 divide-y divide-ink-100">
                {wards.map((w) => (
                  <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span>
                      <span className="font-medium text-ink-900">{w.fullName}</span>
                      <span className="block text-ink-500">{[w.levelLabel, w.schoolName].filter(Boolean).join(" · ") || "No class or school added yet"}</span>
                    </span>
                    {w.consented ? <Badge tone="success">Consent given</Badge> : <Badge tone="warning">Consent needed</Badge>}
                  </li>
                ))}
              </ul>
              <ButtonLink href="/dashboard/learners" variant="outline">
                {wards.length ? "Manage children" : "Add a child"}
              </ButtonLink>
            </div>
          </Card>
        )}

        {user.isStudent && (
          <Card id="learning" className="scroll-mt-20">
            <CardHeader title={user.isGuardian ? "Your own learning" : "Learning details"} description={sharing ? "Your level, school and goals. Tutors you have a confirmed session with see them." : "Your level, school and goals. You can share them with your tutors in Privacy settings."} action={<Visibility kind={sharing ? "shared" : "private"} />} />
            <div className="px-5 pb-5">
              <SelfLearnerForm v={self ?? { fullName: user.fullName }} levels={levels.map((l) => ({ id: l.id, name: l.name }))} courses={subjects.map((s) => ({ id: s.id, name: s.name, category: s.category ?? "Other" }))} part="learning" />
            </div>
          </Card>
        )}

        {tutor && (
          <Card id="teaching" className="scroll-mt-20">
            <CardHeader title="Teaching details" description="Your public page is separate from the documents our team checks." />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border border-ink-200 p-4">
                <Visibility kind="public" label="What students see" />
                <ul className="mt-3 space-y-1.5 text-sm text-ink-700">
                  <Item ok={!!tutor.profile?.headline}>Headline</Item>
                  <Item ok={!!tutor.profile?.bio}>Bio</Item>
                  <Item ok={tutor.subjects.length > 0}>{tutor.subjects.length ? `${tutor.subjects.length} subject${tutor.subjects.length === 1 ? "" : "s"}` : "Subjects"}</Item>
                  <Item ok={!!tutor.profile?.offersOnline || !!tutor.profile?.offersPhysical}>Online or in person</Item>
                </ul>
                <ButtonLink href="/tutor/profile#profile" variant="outline" size="sm" className="mt-4">
                  Edit public details
                </ButtonLink>
              </div>
              <div className="rounded-[var(--radius-md)] border border-ink-200 p-4">
                <Visibility kind="private" label="Only you and our team" />
                <ul className="mt-3 space-y-1.5 text-sm text-ink-700">
                  <Item ok={tutor.profile?.identityStatus === "verified"}>Identity: {VERIFICATION[tutor.profile?.identityStatus ?? "not_submitted"].label.toLowerCase()}</Item>
                  <Item ok={tutor.profile?.qualificationStatus === "verified"}>Qualifications: {VERIFICATION[tutor.profile?.qualificationStatus ?? "not_submitted"].label.toLowerCase()}</Item>
                </ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  <ButtonLink href="/tutor/profile#qualifications" variant="outline" size="sm">
                    Documents
                  </ButtonLink>
                  <ButtonLink href="/tutor/earnings" variant="outline" size="sm">
                    Bank details
                  </ButtonLink>
                </div>
              </div>
            </div>
          </Card>
        )}

        {user.adminRole && (
          <Card id="admin" className="scroll-mt-20">
            <CardHeader title="Admin access" description="Only a Super Admin can change this." action={<Badge tone="teal">{ADMIN_ROLE_LABELS[user.adminRole]}</Badge>} />
            <div className="px-5 pb-5 text-sm text-ink-700">
              {user.adminRole === "super" ? (
                <p>
                  You have every permission. Manage other admins under{" "}
                  <Link href="/admin/admins" className="font-semibold text-brand-600 hover:underline">
                    Admins &amp; permissions
                  </Link>
                  .
                </p>
              ) : (
                <ul className="list-disc space-y-1 pl-5">
                  {[...permissions].map((p) => (
                    <li key={p}>{PERMISSIONS[p]}</li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</dt>
      <dd className="flex flex-wrap gap-1.5">{children}</dd>
    </div>
  );
}

function Item({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className={ok ? "text-teal-600" : "text-ink-400"}>
        {ok ? "✓" : "–"}
      </span>
      {children}
      <span className="sr-only">{ok ? "(done)" : "(missing)"}</span>
    </li>
  );
}
