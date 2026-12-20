"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin, assertUser } from "@/lib/auth";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, uuidSchema } from "@/lib/validation";
import { DECISIONS, ID_DOCUMENT_TYPES, decideVerification, revealDocumentNumber, startIdentityCheck, submitIdentityCheck, type IdDocumentType } from "@/server/verification";

type R = ActionResult<{ redirectTo?: string }> | null;

export type StartResult = ActionResult<{ id: string; nonce: string; steps: string[] }>;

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
    await submitIdentityCheck(user.id, { ...parsed.data, documentFile: doc, frames, captureChecks: String(fd.get("captureChecks") ?? "") });
    revalidatePath("/verify");
    return succeed(undefined, "Submitted. A verification officer will review it and we will notify you.");
  } catch (e) {
    return toActionError(e);
  }
}

async function reviewer() {
  const u = await assertAdmin("verification.review");
  return { id: u.id, adminRole: u.adminRole, permissions: u.permissions };
}

export async function decideVerificationAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await reviewer();
    const parsed = parseForm(z.object({ id: uuidSchema, decision: z.enum(DECISIONS), note: z.string().max(1000).optional().default("") }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await decideVerification(a, parsed.data.id, parsed.data.decision, parsed.data.note);
    revalidatePath("/admin/verification");
    return succeed(undefined, "Decision saved and the person has been notified.");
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
