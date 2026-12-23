"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertUser } from "@/lib/auth";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { emailSchema, parseForm, uuidSchema } from "@/lib/validation";
import {
  RELATIONSHIPS,
  addWard,
  cancelWardClosure,
  inviteCoGuardian,
  removeGuardianLink,
  requestWardClosure,
  respondToGuardianInvite,
  saveSelfLearner,
  setGuardianConsent,
  updateWard,
} from "@/server/learners";
import { submitAgeEvidence, submitGuardianshipEvidence } from "@/server/verification";

type R = ActionResult<{ redirectTo?: string }> | null;

const opt = (max: number) => z.string().trim().max(max).optional().default("");
const optInt = z
  .union([z.literal(""), z.coerce.number().int().positive()])
  .optional()
  .transform((v) => (v === "" || v === undefined ? null : v));

const learnerSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the learner's name").max(120),
  dateOfBirth: z.string().trim().optional().default(""),
  educationLevelId: optInt,
  schoolName: opt(160),
  institution: opt(160),
  faculty: opt(120),
  department: opt(120),
  courseOfStudy: opt(160),
  interests: opt(1000),
  goals: opt(1000),
  preferredSubjectIds: z.array(z.coerce.number().int().positive()).optional().default([]),
});

function pickFile(fd: FormData, name = "document"): File | null {
  const v = fd.get(name);
  return v instanceof File && v.size > 0 ? v : null;
}

function done(message: string): R {
  revalidatePath("/dashboard/learners");
  return succeed(undefined, message);
}

export async function saveSelfLearnerAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(learnerSchema, fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await saveSelfLearner(user.id, { ...parsed.data, dateOfBirth: parsed.data.dateOfBirth || null });
    return done("Your learning profile is saved. Tutors see your level and goals when you book.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function addWardAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(learnerSchema.extend({ relationship: z.enum(RELATIONSHIPS), consent: z.string().optional() }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    if (!parsed.data.consent) return fail("Confirm that you are this learner's parent or guardian.", { consent: ["Required"] });
    await addWard(user.id, { ...parsed.data, dateOfBirth: parsed.data.dateOfBirth || null, consent: true });
    return done(`${parsed.data.fullName} has been added.`);
  } catch (e) {
    return toActionError(e);
  }
}

export async function setGuardianConsentAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const granted = fd.get("granted") === "1";
    if (granted && !fd.get("consent")) return fail("Tick the box to give your consent.", { consent: ["Required"] });
    await setGuardianConsent(user.id, uuidSchema.parse(fd.get("learnerId")), granted);
    return done(granted ? "Consent recorded. You can book sessions for this learner." : "Consent withdrawn. New sessions cannot be booked for this learner. Sessions already booked stay until you cancel them.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateWardAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(learnerSchema.extend({ learnerId: uuidSchema, allowTutorContact: z.string().optional() }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await updateWard(user.id, parsed.data.learnerId, { ...parsed.data, dateOfBirth: parsed.data.dateOfBirth || null, allowTutorContact: !!parsed.data.allowTutorContact });
    return done("Learner details saved.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function requestWardClosureAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ learnerId: uuidSchema, reason: z.string().trim().min(3, "Tell us briefly why").max(500) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await requestWardClosure(user.id, parsed.data.learnerId, parsed.data.reason);
    return done("Closure requested. Our team will confirm with you before anything is removed.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function cancelWardClosureAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    await cancelWardClosure(user.id, uuidSchema.parse(fd.get("learnerId")));
    return done("Closure request withdrawn.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function inviteCoGuardianAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ learnerId: uuidSchema, email: emailSchema, relationship: z.enum(RELATIONSHIPS) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const msg = await inviteCoGuardian(user.id, parsed.data.learnerId, parsed.data.email, parsed.data.relationship);
    return done(msg);
  } catch (e) {
    return toActionError(e);
  }
}

export async function respondToGuardianInviteAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const accept = fd.get("answer") === "accept";
    await respondToGuardianInvite(user.id, uuidSchema.parse(fd.get("learnerId")), accept);
    return done(accept ? "You are now a guardian of this learner." : "Invitation declined.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function removeGuardianLinkAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const learnerId = uuidSchema.parse(fd.get("learnerId"));
    const guardianId = uuidSchema.parse(fd.get("guardianId"));
    await removeGuardianLink(user.id, learnerId, guardianId);
    return done(guardianId === user.id ? "You are no longer linked to this learner." : "Guardian removed.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function submitGuardianshipEvidenceAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const file = pickFile(fd);
    if (!file) return fail("Choose a file to upload.", { document: ["Required"] });
    const note = String(fd.get("note") ?? "").trim();
    await submitGuardianshipEvidence(user.id, uuidSchema.parse(fd.get("learnerId")), file, note || null);
    return done("Uploaded. A verification officer will review it.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function submitAgeEvidenceAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const file = pickFile(fd);
    if (!file) return fail("Choose a file to upload.", { document: ["Required"] });
    await submitAgeEvidence(user.id, uuidSchema.parse(fd.get("learnerId")), file);
    return done("Uploaded. A verification officer will review it.");
  } catch (e) {
    return toActionError(e);
  }
}
