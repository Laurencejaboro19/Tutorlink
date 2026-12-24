"use client";

import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import {
  addWardAction,
  cancelWardClosureAction,
  inviteCoGuardianAction,
  removeGuardianLinkAction,
  requestWardClosureAction,
  respondToGuardianInviteAction,
  saveSelfLearnerAction,
  setGuardianConsentAction,
  submitAgeEvidenceAction,
  submitGuardianshipEvidenceAction,
  updateWardAction,
} from "@/server/learner-actions";

type Level = { id: number; name: string };
type Course = { id: number; name: string; category: string };
export type LearnerValues = {
  id?: string;
  fullName?: string;
  dateOfBirth?: string | null;
  educationLevelId?: number | null;
  schoolName?: string | null;
  institution?: string | null;
  faculty?: string | null;
  department?: string | null;
  courseOfStudy?: string | null;
  interests?: string | null;
  goals?: string | null;
  preferredSubjectIds?: number[];
  allowTutorContact?: boolean;
};

const RELATIONSHIP_OPTIONS = [
  ["parent", "Parent"],
  ["legal_guardian", "Legal guardian"],
  ["relative", "Relative"],
  ["other", "Other carer"],
] as const;

function CourseChoices({ courses, selected }: { courses: Course[]; selected: number[] }) {
  const groups = Array.from(new Set(courses.map((c) => c.category)));
  return (
    <Field label="Courses of interest" name="preferredSubjectIds" help="Hold Ctrl (or ⌘) to pick more than one.">
      <select id="preferredSubjectIds" name="preferredSubjectIds" multiple defaultValue={selected.map(String)} className="tl-input h-40 w-full">
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {courses
              .filter((c) => c.category === g)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

function LearnerFields({ v, levels, courses, adult, nameElsewhere }: { v: LearnerValues; levels: Level[]; courses: Course[]; adult: boolean; nameElsewhere?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {nameElsewhere ? (
        <>
          <input type="hidden" name="fullName" value={v.fullName ?? ""} />
          <input type="hidden" name="dateOfBirth" value={v.dateOfBirth ?? ""} />
        </>
      ) : (
        <>
          <Field label="Full name" name="fullName" required>
            <Input id="fullName" name="fullName" defaultValue={v.fullName ?? ""} maxLength={120} required />
            <FieldError name="fullName" />
          </Field>
          <Field label="Date of birth" name="dateOfBirth" help={adult ? "Optional. Used to confirm you are 18 or older." : "Used to match age-appropriate tutors. Only guardians and reviewers see it."}>
            <Input id="dateOfBirth" name="dateOfBirth" type="date" defaultValue={v.dateOfBirth ?? ""} />
            <FieldError name="dateOfBirth" />
          </Field>
        </>
      )}
      <Field label="Class or level" name="educationLevelId">
        <Select id="educationLevelId" name="educationLevelId" defaultValue={v.educationLevelId ?? ""}>
          <option value="">Choose…</option>
          {levels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>
      {adult ? (
        <>
          <Field label="Institution" name="institution">
            <Input id="institution" name="institution" defaultValue={v.institution ?? ""} maxLength={160} placeholder="e.g. University of Benin" />
          </Field>
          <Field label="Faculty" name="faculty">
            <Input id="faculty" name="faculty" defaultValue={v.faculty ?? ""} maxLength={120} />
          </Field>
          <Field label="Department" name="department">
            <Input id="department" name="department" defaultValue={v.department ?? ""} maxLength={120} />
          </Field>
          <Field label="Course of study" name="courseOfStudy">
            <Input id="courseOfStudy" name="courseOfStudy" defaultValue={v.courseOfStudy ?? ""} maxLength={160} />
          </Field>
        </>
      ) : (
        <Field label="School" name="schoolName">
          <Input id="schoolName" name="schoolName" defaultValue={v.schoolName ?? ""} maxLength={160} />
        </Field>
      )}
      <div className="sm:col-span-2">
        <CourseChoices courses={courses} selected={v.preferredSubjectIds ?? []} />
      </div>
      <Field label="Interests" name="interests">
        <Textarea id="interests" name="interests" defaultValue={v.interests ?? ""} maxLength={1000} rows={3} />
      </Field>
      <Field label="Learning goals" name="goals" help="e.g. pass WAEC Mathematics with an A, or get ready for JSS1.">
        <Textarea id="goals" name="goals" defaultValue={v.goals ?? ""} maxLength={1000} rows={3} />
      </Field>
    </div>
  );
}

/** `part="learning"` leaves out the name and date of birth, for a page that already asks for them. */
export function SelfLearnerForm({ v, levels, courses, part }: { v: LearnerValues; levels: Level[]; courses: Course[]; part?: "learning" }) {
  return (
    <ActionForm action={saveSelfLearnerAction} submitLabel="Save my learning profile" className="space-y-4">
      <LearnerFields v={v} levels={levels} courses={courses} adult nameElsewhere={part === "learning"} />
    </ActionForm>
  );
}

export function AddWardForm({ levels, courses, consentText }: { levels: Level[]; courses: Course[]; consentText: string }) {
  return (
    <ActionForm action={addWardAction} submitLabel="Add learner" className="space-y-4" resetOnSuccess>
      <LearnerFields v={{}} levels={levels} courses={courses} adult={false} />
      <Field label="Your relationship" name="relationship" required>
        <Select id="relationship" name="relationship" defaultValue="parent" required>
          {RELATIONSHIP_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <Checkbox name="consent" value="1" label={consentText} />
      <FieldError name="consent" />
    </ActionForm>
  );
}

export function EditWardForm({ v, levels, courses }: { v: LearnerValues; levels: Level[]; courses: Course[] }) {
  return (
    <ActionForm action={updateWardAction} submitLabel="Save changes" className="space-y-4">
      <input type="hidden" name="learnerId" value={v.id} />
      <LearnerFields v={v} levels={levels} courses={courses} adult={false} />
      <Checkbox name="allowTutorContact" value="1" defaultChecked={v.allowTutorContact} label="Let this learner's tutors message me about their sessions. Tutors never message the learner directly." />
    </ActionForm>
  );
}

export function ConsentForm({ learnerId, given, text }: { learnerId: string; given: boolean; text: string }) {
  return (
    <ActionForm action={setGuardianConsentAction} submitLabel={given ? "Withdraw my consent" : "Give consent"} submitVariant={given ? "outline" : "primary"}>
      <input type="hidden" name="learnerId" value={learnerId} />
      <input type="hidden" name="granted" value={given ? "0" : "1"} />
      {given ? <p className="text-xs text-ink-600">{text}</p> : <Checkbox name="consent" value="1" label={text} />}
      <FieldError name="consent" />
    </ActionForm>
  );
}

export function InviteGuardianForm({ learnerId }: { learnerId: string }) {
  return (
    <ActionForm action={inviteCoGuardianAction} submitLabel="Send invitation" submitVariant="outline" className="grid gap-3 sm:grid-cols-[1fr_auto]" resetOnSuccess>
      <input type="hidden" name="learnerId" value={learnerId} />
      <Field label="Their email address" name="email" help="They need their own account. They see the invitation when they sign in.">
        <Input id={`invite-${learnerId}`} name="email" type="email" required />
        <FieldError name="email" />
      </Field>
      <Field label="Relationship" name="relationship">
        <Select id={`rel-${learnerId}`} name="relationship" defaultValue="parent">
          {RELATIONSHIP_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
    </ActionForm>
  );
}

export function RemoveGuardianButton({ learnerId, guardianId, label }: { learnerId: string; guardianId: string; label: string }) {
  return (
    <ActionForm action={removeGuardianLinkAction} submitLabel={label} submitVariant="outline">
      <input type="hidden" name="learnerId" value={learnerId} />
      <input type="hidden" name="guardianId" value={guardianId} />
    </ActionForm>
  );
}

export function InviteAnswer({ learnerId }: { learnerId: string }) {
  return (
    <div className="flex gap-2">
      <ActionForm action={respondToGuardianInviteAction} submitLabel="Accept">
        <input type="hidden" name="learnerId" value={learnerId} />
        <input type="hidden" name="answer" value="accept" />
      </ActionForm>
      <ActionForm action={respondToGuardianInviteAction} submitLabel="Decline" submitVariant="outline">
        <input type="hidden" name="learnerId" value={learnerId} />
        <input type="hidden" name="answer" value="decline" />
      </ActionForm>
    </div>
  );
}

export function EvidenceForm({ learnerId, kind }: { learnerId: string; kind: "guardianship" | "age" }) {
  return (
    <ActionForm action={kind === "guardianship" ? submitGuardianshipEvidenceAction : submitAgeEvidenceAction} submitLabel="Upload" submitVariant="outline" className="space-y-3" resetOnSuccess>
      <input type="hidden" name="learnerId" value={learnerId} />
      <Field
        label={kind === "guardianship" ? "Proof you can act for this learner" : "Proof of the learner's age"}
        name="document"
        help={
          kind === "guardianship" ? "Birth certificate naming you, an adoption or court order, or a school letter. PDF, JPG or PNG." : "Birth certificate or a school record showing the date of birth. PDF, JPG or PNG."
        }
      >
        <Input id={`doc-${kind}-${learnerId}`} name="document" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required />
        <FieldError name="document" />
      </Field>
      {kind === "guardianship" && (
        <Field label="Note for the reviewer (optional)" name="note">
          <Input id={`note-${learnerId}`} name="note" maxLength={500} />
        </Field>
      )}
    </ActionForm>
  );
}

export function ClosureForm({ learnerId, requested }: { learnerId: string; requested: boolean }) {
  if (requested) {
    return (
      <ActionForm action={cancelWardClosureAction} submitLabel="Withdraw closure request" submitVariant="outline">
        <input type="hidden" name="learnerId" value={learnerId} />
      </ActionForm>
    );
  }
  return (
    <ActionForm action={requestWardClosureAction} submitLabel="Request closure" submitVariant="danger" className="space-y-3">
      <input type="hidden" name="learnerId" value={learnerId} />
      <Field label="Why do you want to close this profile?" name="reason" help="Past sessions and payments stay on record. Our team confirms with you first.">
        <Input id={`reason-${learnerId}`} name="reason" maxLength={500} required />
        <FieldError name="reason" />
      </Field>
    </ActionForm>
  );
}
