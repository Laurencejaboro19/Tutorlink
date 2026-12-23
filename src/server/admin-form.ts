import "server-only";
import { z } from "zod";
import { assertAdmin, getCurrentSession } from "@/lib/auth";
import type { Permission } from "@/lib/permissions";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm } from "@/lib/validation";
import { requirePermission, type AdminActor } from "./admin";
import { verifySecondFactor } from "./mfa";

export type AdminFormResult = ActionResult<{ redirectTo?: string; [k: string]: unknown }> | null;

/**
 * Shared wrapper for staff form actions: a two-step code on the form is checked first, then the
 * permission (with step-up where the permission needs it), then the fields, then the service,
 * which checks the permission again on the actor.
 */
export async function adminForm<T extends z.ZodTypeAny>(permission: Permission, schema: T, formData: FormData, fn: (actor: AdminActor, data: z.infer<T>) => Promise<string | AdminFormResult | void>): Promise<AdminFormResult> {
  try {
    const code = String(formData.get("stepUpCode") ?? "").trim();
    if (code) {
      const current = await getCurrentSession();
      if (current) await verifySecondFactor(current.user.id, current.session.id, code);
    }
    const user = await assertAdmin(permission);
    const actor: AdminActor = { id: user.id, adminRole: user.adminRole, permissions: user.permissions };
    requirePermission(actor, permission);
    const parsed = parseForm(schema, formData);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const out = await fn(actor, parsed.data);
    if (typeof out === "string") return succeed(undefined, out);
    return out ?? succeed(undefined, "Done.");
  } catch (e) {
    return toActionError(e);
  }
}

/** Checkbox fields: present and "on", or absent. */
export const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
/** Optional whole number: blank means "no value". */
export const optionalInt = z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), z.coerce.number().int().min(0).nullable());
export const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
