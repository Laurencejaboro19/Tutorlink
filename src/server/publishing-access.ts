import "server-only";
import { notFound, redirect } from "next/navigation";
import { adminMfaState, getCurrentSession, loadAdminPermissions, requireUser, twoStepHref } from "@/lib/auth";
import type { AdminActor } from "./admin";
import { capabilities, type Capabilities } from "./originals";

/** Publishing staff and admins with an originals.* permission. Admin powers need the two-step sign-in, as everywhere. */
export async function requirePublishing(need?: keyof Capabilities): Promise<{ user: Awaited<ReturnType<typeof requireUser>>; actor: AdminActor; c: Capabilities }> {
  const user = await requireUser();
  const current = await getCurrentSession();
  const actor: AdminActor = { id: user.id, adminRole: user.adminRole, permissions: user.adminRole ? await loadAdminPermissions(user.id, user.adminRole) : undefined };
  const c = await capabilities(actor);
  if (!c.any) notFound();
  if (user.adminRole && current) {
    const mfa = await adminMfaState(user, current.session);
    if (mfa !== "ok") redirect(await twoStepHref(mfa, "/publishing"));
  }
  if (need && !c[need]) redirect("/publishing");
  return { user, actor, c };
}
