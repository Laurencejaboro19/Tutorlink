"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { assertAdmin, assertUser, getCurrentSession } from "@/lib/auth";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, uuidSchema } from "@/lib/validation";
import { COMPONENTS, FEATURE_KEYS, VERIFY_ROLES, type Feature } from "@/server/access";
import { runIdentityChecks } from "@/server/identity-checks";
import { verifySecondFactor } from "@/server/mfa";
import { confirmPhoneCode, sendPhoneCode } from "@/server/phone-codes";
import { userForm } from "@/server/user-form";
import { approveRole, confirmPhone, holdRole, reinstateRole, setFeatureRule, setRoleRequirements, suspendRole } from "@/server/verification-admin";
import { DECISIONS, ID_DOCUMENT_TYPES, decideVerification, deleteMyFrames, revealDocumentNumber, startIdentityCheck, submitIdentityCheck, type IdDocumentType } from "@/server/verification";

type R = ActionResult<{ redirectTo?: string }> | null;

export type StartResult = ActionResult<Awaited<ReturnType<typeof startIdentityCheck>>>;

export async function startIdentityCheckAction(roleContext: "tutor" | "student" | "guardian"): Promise<StartResult> {
  try {
    const user = await assertUser();
    const res = await startIdentityCheck(user, roleContext);
    return succeed(res);
  } catch (e) {
    return toActionError(e);
  }
}

const docTypes = Object.keys(ID_DOCUMENT_TYPES) as [IdDocumentType, ...IdDocumentType[]];

export async function submitIdentityCheckAction(fd: FormData): Promise<ActionResult> {
  try {
    const user = await assertUser();
    const parsed = parseForm(
      z.object({ requestId: uuidSchema, nonce: z.string().min(10).max(80), documentType: z.enum(docTypes), documentNumber: z.string().trim().min(5).max(30), consent: z.string().optional() }),
      fd,
    );
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    if (!parsed.data.consent) return fail("Confirm that the document is yours and agree to the check.", { consent: ["Required"] });
    const doc = fd.get("document");
    if (!(doc instanceof File) || doc.size === 0) return fail("Add a photo or scan of your document.", { document: ["Required"] });
    const frames = fd.getAll("frames").filter((f): f is File => f instanceof File && f.size > 0);
    const { checking, id } = await submitIdentityCheck(user.id, { ...parsed.data, documentFile: doc, frames, captureChecks: String(fd.get("captureChecks") ?? ""), liveness: String(fd.get("liveness") ?? "") });
    // The answer goes back at once; the checks run after it, and the timed job picks up any that fail.
    if (checking) after(() => runIdentityChecks(id).catch((e) => console.error("identity checks", e instanceof Error ? e.message : e)));
    revalidatePath("/verify");
    return succeed(undefined, checking ? "Submitted. We are checking it now and will tell you the result." : "Submitted. A verification officer will review it and we will notify you.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function sendPhoneCodeAction(_p: R, fd: FormData): Promise<R> {
  return userForm(z.object({}), fd, async (u) => `Code sent to ${(await sendPhoneCode(u.id)).phone}.`);
}
export async function confirmPhoneCodeAction(_p: R, fd: FormData): Promise<R> {
  return userForm(z.object({ code: z.string().trim().min(6, "Enter the 6 numbers").max(7) }), fd, async (u, d) => {
    await confirmPhoneCode(u.id, d.code);
    revalidatePath("/verify");
    return "Your number is confirmed.";
  });
}

export async function deleteMyFramesAction(): Promise<ActionResult> {
  try {
    const user = await assertUser();
    const n = await deleteMyFrames(user.id);
    revalidatePath("/verify");
    return succeed(undefined, n ? "Your camera pictures were deleted." : "There are no camera pictures to delete.");
  } catch (e) {
    return toActionError(e);
  }
}

/** A fresh two-step code, when the form carries one, is checked before the guard that needs it. */
async function stepUpFrom(fd: FormData) {
  const code = String(fd.get("stepUpCode") ?? "").trim();
  const current = code ? await getCurrentSession() : null;
  if (current) await verifySecondFactor(current.user.id, current.session.id, code);
}

async function reviewer(need: "verification.review" | "verification.suspend" | "verification.configure" = "verification.review") {
  const u = await assertAdmin(need);
  return { id: u.id, adminRole: u.adminRole, permissions: u.permissions };
}

export async function decideVerificationAction(_p: R, fd: FormData): Promise<R> {
  try {
    const parsed = parseForm(z.object({ id: uuidSchema, decision: z.enum(DECISIONS), note: z.string().max(1000).optional().default(""), liveness: z.enum(["passed", "failed"]).optional(), finalApproval: z.string().optional() }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const d = parsed.data;
    const a = await reviewer(d.decision === "suspended" ? "verification.suspend" : "verification.review");
    const { approvedRoles } = await decideVerification(a, d.id, d.decision, d.note, { liveness: d.liveness, finalApproval: !!d.finalApproval });
    revalidatePath("/admin/verification");
    return succeed(undefined, `Decision saved and the person has been notified.${approvedRoles.length ? ` Fully approved as ${approvedRoles.join(" and ")}.` : d.decision === "verified" ? " Other steps are still open, so they are not fully approved yet." : ""}`);
  } catch (e) {
    return toActionError(e);
  }
}

export async function revealDocumentNumberAction(id: string): Promise<ActionResult<{ number: string }>> {
  try {
    const a = await reviewer();
    return succeed({ number: await revealDocumentNumber(a, uuidSchema.parse(id)) });
  } catch (e) {
    return toActionError(e);
  }
}

export async function closeLearnerAction(_p: R, fd: FormData): Promise<R> {
  try {
    const u = await assertAdmin("users.moderate");
    if (!fd.get("confirm")) return fail("Confirm you have checked with the guardian.", { confirm: ["Required"] });
    const { adminCloseLearner } = await import("@/server/learners");
    await adminCloseLearner({ id: u.id, adminRole: u.adminRole }, uuidSchema.parse(fd.get("learnerId")), String(fd.get("note") ?? ""));
    revalidatePath("/admin/verification");
    return succeed(undefined, "Profile closed and the guardians were told.");
  } catch (e) {
    return toActionError(e);
  }
}

/* Role-level decisions: final approval, sending back, suspension */

const roleSchema = z.object({ userId: uuidSchema, role: z.enum(VERIFY_ROLES), note: z.string().max(1000).optional().default(""), confirm: z.string().optional() });

export async function accessDecisionAction(_p: R, fd: FormData): Promise<R> {
  try {
    const parsed = parseForm(roleSchema.extend({ what: z.enum(["approve", "needs_info", "rejected", "suspend", "reinstate"]) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const { userId, role, note, what } = parsed.data;
    const a = await reviewer(what === "suspend" || what === "reinstate" ? "verification.suspend" : "verification.review");
    let message = "Saved and the person has been told.";
    if (what === "approve") await approveRole(a, userId, role, note);
    else if (what === "suspend") {
      const { upcoming } = await suspendRole(a, userId, role, note);
      message = upcoming ? `Suspended. They have ${upcoming} booked session${upcoming === 1 ? "" : "s"} that will still go ahead. Check whether any should be cancelled for safety.` : "Suspended. They have no booked sessions.";
    } else if (what === "reinstate") message = `Suspension lifted. Status is now ${(await reinstateRole(a, userId, role, note)).replaceAll("_", " ")}.`;
    else await holdRole(a, userId, role, what, note);
    revalidatePath("/admin/verification");
    return succeed(undefined, message);
  } catch (e) {
    return toActionError(e);
  }
}

export async function confirmPhoneAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await reviewer();
    if (!fd.get("confirm")) return fail("Confirm that you called the number.", { confirm: ["Required"] });
    await confirmPhone(a, uuidSchema.parse(fd.get("userId")));
    return succeed(undefined, "Phone number marked as confirmed.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function setFeatureRuleAction(_p: R, fd: FormData): Promise<R> {
  try {
    const parsed = parseForm(z.object({ feature: z.enum(FEATURE_KEYS as [Feature, ...Feature[]]), requirement: z.enum(["none", "actor", "both"]) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await stepUpFrom(fd);
    const a = await reviewer("verification.configure");
    await setFeatureRule(a, parsed.data.feature, parsed.data.requirement);
    revalidatePath("/admin/verification/rules");
    return succeed(undefined, "Rule saved. It applies from now on, everywhere.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function setRoleRequirementsAction(_p: R, fd: FormData): Promise<R> {
  try {
    const parsed = parseForm(z.object({ role: z.enum(VERIFY_ROLES) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await stepUpFrom(fd);
    const a = await reviewer("verification.configure");
    await setRoleRequirements(a, parsed.data.role, COMPONENTS.filter((c) => fd.get(`c_${c}`)));
    revalidatePath("/admin/verification/rules");
    return succeed(undefined, "Saved. People still being verified follow the new list. Approvals already given stand until they expire.");
  } catch (e) {
    return toActionError(e);
  }
}
