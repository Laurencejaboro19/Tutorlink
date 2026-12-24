import { and, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { allowAdminChange } from "./admin-change";
import { db } from "./index";
import { adminInvites, auditLogs, users } from "./schema";
import { isAdminRole, type AdminRole } from "../lib/permissions";

/**
 * Admin invitations, in the one place the web app and the release step share (so nothing here
 * may import "server-only"). An invitation is only ever honoured for a confirmed email, only
 * once, and never changes the role of somebody who is already staff.
 */
type Exec = Parameters<Parameters<typeof db.transaction>[0]>[0];
const DAY = 86_400_000;
export const INVITE_DAYS = 60;

export async function acceptInvite(tx: Exec, userId: string): Promise<AdminRole | null> {
  const [u] = await tx.select({ email: users.email, verified: users.emailVerifiedAt, role: users.adminRole, deleted: users.deletedAt, status: users.status }).from(users).where(eq(users.id, userId)).for("update");
  if (!u?.verified || u.role || u.deleted || u.status !== "active") return null;
  const [inv] = await tx
    .select()
    .from(adminInvites)
    .where(and(eq(adminInvites.email, u.email.trim().toLowerCase()), isNull(adminInvites.acceptedAt), isNull(adminInvites.revokedAt), gt(adminInvites.expiresAt, new Date())))
    .for("update");
  if (!inv) return null;
  await tx.update(adminInvites).set({ acceptedAt: new Date(), acceptedBy: userId }).where(eq(adminInvites.id, inv.id));
  await allowAdminChange(tx, "invite");
  await tx.update(users).set({ adminRole: inv.role, updatedAt: new Date() }).where(eq(users.id, userId));
  await tx.insert(auditLogs).values({ actorId: inv.invitedBy, action: "admin.invite_accepted", targetType: "user", targetId: userId, before: { adminRole: null }, after: { adminRole: inv.role, source: inv.source, inviteId: inv.id } });
  return inv.role;
}

/**
 * Someone who only works on the platform's team is not asked to become a student or a tutor first.
 * Anyone with a learning or teaching role still finishes the normal setup.
 */
export async function finishAdminSetup(tx: Pick<Exec, "update">, userId: string) {
  await tx
    .update(users)
    .set({ onboardingStep: "complete", updatedAt: new Date() })
    .where(and(eq(users.id, userId), isNotNull(users.adminRole), isNotNull(users.emailVerifiedAt), eq(users.isStudent, false), eq(users.isTutor, false), ne(users.onboardingStep, "complete")));
}

/** ADMIN_INVITES="person@example.com:admin, other@example.com:verification" */
export function parseSetupInvites(raw: string | undefined): { email: string; role: AdminRole }[] {
  const out: { email: string; role: AdminRole }[] = [];
  for (const part of (raw ?? "").split(",")) {
    const [email, role = "admin"] = part.split(":").map((x) => x.trim().toLowerCase());
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? "")) continue;
    if (!isAdminRole(role) || role === "super") continue; // a Super Admin is only ever made by another one
    out.push({ email, role });
  }
  return out;
}

/** Runs at each release. An invitation already used, cancelled or lapsed is not made again. */
export async function importSetupInvites(raw = process.env.ADMIN_INVITES): Promise<{ added: number; accepted: number }> {
  let added = 0;
  let accepted = 0;
  for (const { email, role } of parseSetupInvites(raw)) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admin_invite'))`);
      const [had] = await tx.select({ id: adminInvites.id }).from(adminInvites).where(eq(adminInvites.email, email)).limit(1);
      const [u] = await tx.select({ id: users.id, role: users.adminRole }).from(users).where(and(sql`lower(${users.email}) = ${email}`, isNull(users.deletedAt)));
      if (!had && !u?.role) {
        const [inv] = await tx.insert(adminInvites).values({ email, role, source: "setup", expiresAt: new Date(Date.now() + INVITE_DAYS * DAY) }).returning({ id: adminInvites.id });
        await tx.insert(auditLogs).values({ actorId: null, action: "admin.invite_created", targetType: "admin_invite", targetId: inv.id, after: { role, source: "setup" } });
        added++;
      }
      if (u && (await acceptInvite(tx, u.id))) accepted++;
    });
  }
  return { added, accepted };
}
