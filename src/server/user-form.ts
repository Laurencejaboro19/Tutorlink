import "server-only";
import { z } from "zod";
import { assertUser, loadAdminPermissions } from "@/lib/auth";
import { fail, succeed, toActionError } from "@/lib/result";
import { parseForm } from "@/lib/validation";
import type { AdminActor } from "./admin";
import type { AdminFormResult } from "./admin-form";

export type Member = AdminActor & { isTutor: boolean };

/** Form wrapper for signed-in people: session, then fields, then the service, which does the real permission checks. */
export async function userForm<T extends z.ZodTypeAny>(schema: T, fd: FormData, fn: (user: Member, d: z.infer<T>) => Promise<string | AdminFormResult | void>): Promise<AdminFormResult> {
  try {
    const u = await assertUser();
    if (u.onboardingStep !== "complete") return fail("Finish setting up your account first.");
    const parsed = parseForm(schema, fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const out = await fn({ id: u.id, isTutor: u.isTutor, adminRole: u.adminRole, permissions: u.adminRole ? await loadAdminPermissions(u.id, u.adminRole) : undefined }, parsed.data);
    return typeof out === "string" ? succeed(undefined, out) : (out ?? succeed(undefined, "Done."));
  } catch (e) {
    return toActionError(e);
  }
}
