"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertUser } from "@/lib/auth";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { emailSchema, parseForm, uuidSchema } from "@/lib/validation";
import { adminForm, type AdminFormResult } from "@/server/admin-form";
import { askIdentityChange, cancelEmailChange, cancelIdentityChange, confirmEmailChange, decideIdentityChange, savePersonal, startEmailChange } from "@/server/profile";

type R = ActionResult<{ redirectTo?: string; debugLink?: string }> | null;

const name = z
  .string()
  .trim()
  .min(2, "Enter your full name")
  .max(120)
  .refine((v) => /\p{L}/u.test(v) && !/[<>{}\\]/.test(v), "Use letters, spaces, hyphens and apostrophes");
const dob = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || null);
const personalSchema = z.object({ fullName: name, displayName: z.string().trim().min(2, "At least 2 characters").max(60).refine((v) => !/[<>{}\\]/.test(v), "Use letters and numbers"), dateOfBirth: dob });

async function run(work: (userId: string) => Promise<string>): Promise<R> {
  try {
    const user = await assertUser();
    const message = await work(user.id);
    revalidatePath("/profile");
    return succeed(undefined, message);
  } catch (e) {
    return toActionError(e);
  }
}

export async function savePersonalAction(_p: R, fd: FormData): Promise<R> {
  const parsed = parseForm(personalSchema, fd);
  if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
  return run(async (id) => {
    await savePersonal(id, parsed.data);
    return "Your details are saved.";
  });
}

export async function askIdentityChangeAction(_p: R, fd: FormData): Promise<R> {
  const parsed = parseForm(z.object({ fullName: name, dateOfBirth: dob, reason: z.string().trim().min(10, "Say in a sentence why this needs to change").max(500) }), fd);
  if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
  return run(async (id) => {
    await askIdentityChange(id, parsed.data);
    return "Your request is with our team. Nothing changes until they answer.";
  });
}

export async function cancelIdentityChangeAction(): Promise<R> {
  return run(async (id) => {
    await cancelIdentityChange(id);
    return "Your request is cancelled.";
  });
}

export async function startEmailChangeAction(_p: R, fd: FormData): Promise<R> {
  const parsed = parseForm(z.object({ email: emailSchema, password: z.string().min(1, "Enter your password") }), fd);
  if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
  try {
    const user = await assertUser();
    const sent = await startEmailChange(user, parsed.data.email, parsed.data.password);
    revalidatePath("/profile");
    return succeed({ debugLink: sent.debugLink }, sent.delivered || sent.debugLink ? `We sent a link to ${parsed.data.email}. Your address changes when you open it.` : "We could not send the email just now. Your address has not changed.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function cancelEmailChangeAction(): Promise<R> {
  return run(async (id) => {
    await cancelEmailChange(id);
    return "Your email address stays as it is.";
  });
}

export async function confirmEmailChangeAction(_p: R, fd: FormData): Promise<R> {
  try {
    const out = await confirmEmailChange(String(fd.get("token") ?? ""));
    return out.ok ? succeed(undefined, out.message) : fail(out.message);
  } catch (e) {
    return toActionError(e);
  }
}

export async function decideIdentityChangeAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("verification.review", z.object({ id: uuidSchema, decision: z.enum(["approve", "decline"]), note: z.string().trim().max(500).optional().default("") }), fd, async (actor, d) => {
    await decideIdentityChange(actor, d.id, d.decision === "approve", d.note);
    revalidatePath("/admin/requests");
    return d.decision === "approve" ? "Corrected. The person has been told." : "Declined. The person has been told.";
  });
}
