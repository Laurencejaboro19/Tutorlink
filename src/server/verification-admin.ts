import "server-only";
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { users, verificationEvents, verificationFeatureRules, verificationProfiles, verificationRoleRequirements } from "@/db/schema";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { DomainError } from "@/lib/result";
import {
  COMPONENTS,
  FEATURE_KEYS,
  FEATURES,
  grantApproval,
  lockProfile,
  missingFor,
  onAccessLost,
  ROLE_LABELS,
  roleRequirements,
  rolesOf,
  setStatus,
  syncRole,
  VERIFY_ROLES,
  verificationState,
  type AccessStatus,
  type Component,
  type Feature,
  type Requirement,
  type VerifyRole,
} from "@/server/access";
import { requirePermission, type AdminActor } from "@/server/admin";

/** Staff side of the central verification service: final approval, holds, suspension and rules. */

function notSelf(actor: AdminActor, userId: string) {
  if (actor.id === userId) throw new DomainError("You cannot decide your own verification. Another reviewer must do it.", "forbidden");
}

/** Approve every role this person holds whose evidence is complete. Used with a document decision. */
export async function approveIfComplete(tx: Tx, actor: AdminActor, userId: string, note: string | null): Promise<VerifyRole[]> {
  const role = requirePermission(actor, "verification.review");
  notSelf(actor, userId);
  const [u] = await tx.select({ isTutor: users.isTutor, isStudent: users.isStudent, isGuardian: users.isGuardian }).from(users).where(eq(users.id, userId));
  const done: VerifyRole[] = [];
  for (const r of rolesOf(u)) {
    const p = await lockProfile(tx, userId, r);
    if (p.status === "approved" || p.status === "suspended") continue;
    if ((await missingFor(tx, userId, r)).length) continue;
    await grantApproval(tx, p, actor.id, note);
    await audit({ actorId: actor.id, actorRole: role, action: "access.approved", targetType: "user", targetId: userId, before: { status: p.status }, after: { role: r } }, tx);
    done.push(r);
  }
  return done;
}

/** Final approval of one role. Refused while any required check is missing. */
export async function approveRole(actor: AdminActor, userId: string, verifyRole: VerifyRole, note: string) {
  const role = requirePermission(actor, "verification.review");
  notSelf(actor, userId);
  await db.transaction(async (tx) => {
    const p = await lockProfile(tx, userId, verifyRole);
    if (p.status === "approved") throw new DomainError("Already approved.");
    if (p.status === "suspended") throw new DomainError("This verification is suspended. Reinstate it instead.");
    const missing = await missingFor(tx, userId, verifyRole);
    if (missing.length) throw new DomainError(`Not ready yet. Still missing: ${missing.map((m) => m.label.toLowerCase()).join(", ")}.`, "incomplete");
    await grantApproval(tx, p, actor.id, note.trim() || null);
    await audit({ actorId: actor.id, actorRole: role, action: "access.approved", targetType: "user", targetId: userId, before: { status: p.status }, after: { role: verifyRole, note: note.trim() || null } }, tx);
  });
}

/** Send a role back to the person: more information needed, or not approved. Stands until they submit something new. */
export async function holdRole(actor: AdminActor, userId: string, verifyRole: VerifyRole, decision: "needs_info" | "rejected", note: string) {
  const role = requirePermission(actor, "verification.review");
  notSelf(actor, userId);
  const text = note.trim();
  if (text.length < 5) throw new DomainError("Write a short note the person will see, explaining what to do next.");
  await db.transaction(async (tx) => {
    const p = await lockProfile(tx, userId, verifyRole);
    if (p.status === "approved") throw new DomainError("This person is already approved. Suspend the verification instead.");
    if (p.status === "suspended") throw new DomainError("This verification is suspended.");
    await setStatus(tx, p, { status: decision, reason: text, heldAt: new Date() }, actor.id, text);
    await notify({ userId, type: "verification.needs_info", title: decision === "needs_info" ? `We need more for your ${ROLE_LABELS[verifyRole].toLowerCase()} verification` : `Your ${ROLE_LABELS[verifyRole].toLowerCase()} verification was not approved`, body: text, href: "/verify", dedupeKey: `access:${p.id}:${decision}:${Date.now()}` }, tx);
    await audit({ actorId: actor.id, actorRole: role, action: `access.${decision}`, targetType: "user", targetId: userId, before: { status: p.status }, after: { role: verifyRole, note: text } }, tx);
  });
}

/** Suspend at once. Existing sessions and purchases stay; the number of booked sessions comes back for the admin to weigh. */
export async function suspendRole(actor: AdminActor, userId: string, verifyRole: VerifyRole, reason: string): Promise<{ upcoming: number }> {
  const role = requirePermission(actor, "verification.suspend");
  notSelf(actor, userId);
  const text = reason.trim();
  if (text.length < 5) throw new DomainError("Give a reason. The person will see it.");
  return db.transaction(async (tx) => {
    const p = await lockProfile(tx, userId, verifyRole);
    if (p.status === "suspended") throw new DomainError("Already suspended.");
    await setStatus(tx, p, { status: "suspended", reason: text, suspendedAt: new Date(), suspendedBy: actor.id, heldAt: null }, actor.id, text);
    const res = await onAccessLost(tx, userId, verifyRole, "suspended", text);
    await audit({ actorId: actor.id, actorRole: role, action: "access.suspended", targetType: "user", targetId: userId, before: { status: p.status }, after: { role: verifyRole, reason: text, upcomingSessions: res.upcoming } }, tx);
    return res;
  });
}

/** Lift a suspension. Goes straight back to approved when the evidence still stands, else back to the queue. */
export async function reinstateRole(actor: AdminActor, userId: string, verifyRole: VerifyRole, note: string): Promise<AccessStatus> {
  const role = requirePermission(actor, "verification.suspend");
  notSelf(actor, userId);
  return db.transaction(async (tx) => {
    const p = await lockProfile(tx, userId, verifyRole);
    if (p.status !== "suspended") throw new DomainError("This verification is not suspended.");
    let status: AccessStatus;
    if (p.approvedAt && (!p.expiresAt || p.expiresAt > new Date()) && !(await missingFor(tx, userId, verifyRole)).length) {
      await grantApproval(tx, p, actor.id, note.trim() || "Reinstated");
      status = "approved";
    } else {
      await setStatus(tx, p, { status: "pending", reason: null, suspendedAt: null, suspendedBy: null }, actor.id, note.trim() || "Suspension lifted");
      status = await syncRole(tx, userId, verifyRole, { actorId: actor.id });
      await notify({ userId, type: "verification.needs_info", title: "Your verification suspension was lifted", body: note.trim() || "Finish the remaining steps to get your access back.", href: "/verify", dedupeKey: `access:${p.id}:lifted:${Date.now()}` }, tx);
    }
    await audit({ actorId: actor.id, actorRole: role, action: "access.reinstated", targetType: "user", targetId: userId, before: { status: "suspended" }, after: { role: verifyRole, status, note: note.trim() || null } }, tx);
    return status;
  });
}

/** Staff called the number and the right person answered. The other way is a texted code: see phone-codes.ts. */
export async function confirmPhone(actor: AdminActor, userId: string) {
  const role = requirePermission(actor, "verification.review");
  notSelf(actor, userId);
  await db.transaction(async (tx) => {
    const [u] = await tx.select({ phone: users.phone, at: users.phoneVerifiedAt }).from(users).where(eq(users.id, userId)).for("update");
    if (!u?.phone) throw new DomainError("This person has no phone number on file.");
    if (u.at) throw new DomainError("Already confirmed.");
    await tx.update(users).set({ phoneVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, userId));
    await audit({ actorId: actor.id, actorRole: role, action: "access.phone_confirmed", targetType: "user", targetId: userId }, tx);
    const [r] = await tx.select({ isTutor: users.isTutor, isStudent: users.isStudent, isGuardian: users.isGuardian }).from(users).where(eq(users.id, userId));
    for (const x of rolesOf(r)) await syncRole(tx, userId, x, { actorId: actor.id });
  });
}

/* ------------------------------------------------------------------ */
/* Monitoring                                                          */
/* ------------------------------------------------------------------ */

export async function listAccess(actor: AdminActor, f: { status?: string; role?: string; q?: string }) {
  requirePermission(actor, "verification.review");
  const conds: SQL[] = [];
  if (f.status && (verificationProfiles.status.enumValues as readonly string[]).includes(f.status)) conds.push(eq(verificationProfiles.status, f.status as AccessStatus));
  else if (!f.q) conds.push(inArray(verificationProfiles.status, ["under_review", "needs_info", "pending"]));
  if (f.role && (VERIFY_ROLES as readonly string[]).includes(f.role)) conds.push(eq(verificationProfiles.role, f.role as VerifyRole));
  if (f.q) conds.push(or(ilike(users.fullName, `%${f.q}%`), ilike(users.email, `%${f.q}%`))!);
  const rows = await db
    .select({ id: verificationProfiles.id, userId: users.id, name: users.fullName, email: users.email, role: verificationProfiles.role, status: verificationProfiles.status, reason: verificationProfiles.reason, expiresAt: verificationProfiles.expiresAt, updatedAt: verificationProfiles.updatedAt })
    .from(verificationProfiles)
    .innerJoin(users, eq(users.id, verificationProfiles.userId))
    .where(and(...conds))
    .orderBy(asc(verificationProfiles.updatedAt))
    .limit(200);
  const counts = await db.select({ role: verificationProfiles.role, status: verificationProfiles.status, n: sql<number>`count(*)::int` }).from(verificationProfiles).groupBy(verificationProfiles.role, verificationProfiles.status);
  return { rows, counts };
}

export async function accessDetail(actor: AdminActor, userId: string) {
  requirePermission(actor, "verification.review");
  const [u] = await db.select({ id: users.id, fullName: users.fullName, email: users.email, phone: users.phone, phoneVerifiedAt: users.phoneVerifiedAt, isTutor: users.isTutor, isStudent: users.isStudent, isGuardian: users.isGuardian }).from(users).where(eq(users.id, userId));
  if (!u) throw new DomainError("Person not found.", "not_found");
  const roles = await verificationState(u);
  const history = await db
    .select({ e: verificationEvents, actorName: users.fullName })
    .from(verificationEvents)
    .leftJoin(users, eq(users.id, verificationEvents.actorId))
    .where(eq(verificationEvents.userId, userId))
    .orderBy(desc(verificationEvents.createdAt))
    .limit(50);
  return { user: u, roles, history };
}

/* ------------------------------------------------------------------ */
/* Rules (Super Admin, or someone given verification.configure)        */
/* ------------------------------------------------------------------ */

export async function setFeatureRule(actor: AdminActor, feature: Feature, requirement: Requirement) {
  const role = requirePermission(actor, "verification.configure");
  if (!FEATURE_KEYS.includes(feature)) throw new DomainError("Unknown feature.");
  if (requirement === "both" && !FEATURES[feature].both) throw new DomainError("That feature involves only one person.");
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(verificationFeatureRules).where(eq(verificationFeatureRules.feature, feature)).for("update");
    await tx
      .insert(verificationFeatureRules)
      .values({ feature, requirement, updatedBy: actor.id })
      .onConflictDoUpdate({ target: verificationFeatureRules.feature, set: { requirement, updatedBy: actor.id, updatedAt: new Date() } });
    await audit({ actorId: actor.id, actorRole: role, action: "access.rule_changed", targetType: "verification_rule", targetId: feature, before: { requirement: before?.requirement ?? null }, after: { requirement } }, tx);
  });
}

/** Set which checks a role needs. Identity stays required for tutors and guardians: they are trusted with children. */
export async function setRoleRequirements(actor: AdminActor, verifyRole: VerifyRole, components: Component[]) {
  const role = requirePermission(actor, "verification.configure");
  const set = new Set(components.filter((c) => COMPONENTS.includes(c)));
  if (verifyRole !== "tutor") set.delete("qualification");
  if (!set.has("email")) throw new DomainError("A confirmed email address is always required.");
  if (verifyRole !== "student" && !set.has("identity")) throw new DomainError("Tutors and guardians must always have their identity checked.");
  const before = (await roleRequirements())[verifyRole];
  await db.transaction(async (tx) => {
    for (const component of COMPONENTS) {
      if (component === "qualification" && verifyRole !== "tutor") continue;
      await tx
        .insert(verificationRoleRequirements)
        .values({ role: verifyRole, component, required: set.has(component), updatedBy: actor.id })
        .onConflictDoUpdate({ target: [verificationRoleRequirements.role, verificationRoleRequirements.component], set: { required: set.has(component), updatedBy: actor.id, updatedAt: new Date() } });
    }
    await audit({ actorId: actor.id, actorRole: role, action: "access.requirements_changed", targetType: "verification_rule", targetId: verifyRole, before: { required: before }, after: { required: [...set] } }, tx);
  });
  // People still in progress move on (or gain steps) straight away; approvals already given stand until they expire.
  const open = await db.select({ userId: verificationProfiles.userId }).from(verificationProfiles).where(and(eq(verificationProfiles.role, verifyRole), inArray(verificationProfiles.status, ["not_started", "pending", "under_review", "needs_info"]))).limit(2000);
  for (const o of open) await db.transaction((tx) => syncRole(tx, o.userId, verifyRole, { actorId: actor.id }));
}
