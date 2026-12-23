import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { INVITE_DAYS } from "@/db/invites";
import {
  adminInvites,
  adminNotes,
  adminPermissionOverrides,
  auditLogs,
  premiumCodeRedemptions,
  premiumCodes,
  sessions,
  subscriptions,
  tutorProfiles,
  users,
} from "@/db/schema";
import { audit } from "@/lib/audit";
import { assertFeature } from "@/lib/features";
import { notify } from "@/lib/notify";
import { ADMIN_ROLE_LABELS, PERMISSIONS, type AdminRole, type Permission } from "@/lib/permissions";
import { DomainError } from "@/lib/result";
import { assertCan } from "@/server/access";
import { setSetting, type SettingKey } from "@/lib/settings";
import { addDays } from "@/lib/time";
import { requirePermission, setAdminRole, type AdminActor } from "./admin";
import { disableTotp } from "./mfa";
import { getActiveSubscription, type PlanCode } from "./plans";

/**
 * Super Admin command centre services: admins and permissions, user notes and flags,
 * premium access management (grants, extensions, codes), and emergency controls.
 * Every mutation is permission-checked here and written to the audit log.
 */

/** "Lifetime" premium is stored as an end date far in the future so every expiry check keeps working. */
export const LIFETIME_END = new Date("2099-12-31T23:59:59Z");

/* ------------------------------------------------------------------ */
/* Admins and permissions                                              */
/* ------------------------------------------------------------------ */

export async function listAdmins() {
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      adminRole: users.adminRole,
      status: users.status,
      mfaEnabledAt: users.mfaEnabledAt,
      lastSeenAt: users.lastSeenAt,
      sessions: sql<number>`(select count(*) from ${sessions} s where s.user_id = "users"."id" and s.expires_at > now())`,
    })
    .from(users)
    .where(and(isNotNull(users.adminRole), isNull(users.deletedAt)))
    .orderBy(users.adminRole, users.fullName);
  const overrides = rows.length
    ? await db.select().from(adminPermissionOverrides).where(inArray(adminPermissionOverrides.userId, rows.map((r) => r.id)))
    : [];
  return rows.map((r) => ({ ...r, overrides: overrides.filter((o) => o.userId === r.id) }));
}

/** Invitations nobody has taken up yet. */
export const listAdminInvites = () => db.select().from(adminInvites).where(and(isNull(adminInvites.acceptedAt), isNull(adminInvites.revokedAt), gt(adminInvites.expiresAt, new Date()))).orderBy(desc(adminInvites.createdAt));

/** For somebody with no confirmed account yet. Access starts when they sign up and confirm that email. */
export async function inviteAdmin(actor: AdminActor, email: string, role: AdminRole) {
  const actorRole = requirePermission(actor, "admins.manage");
  const e = email.trim().toLowerCase();
  await db.transaction(async (tx) => {
    // A newer invitation replaces an older one for the same email.
    await tx.update(adminInvites).set({ revokedAt: new Date() }).where(and(eq(adminInvites.email, e), isNull(adminInvites.acceptedAt), isNull(adminInvites.revokedAt)));
    const [inv] = await tx.insert(adminInvites).values({ email: e, role, invitedBy: actor.id, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) }).returning({ id: adminInvites.id });
    await audit({ actorId: actor.id, actorRole, action: "admin.invite_created", targetType: "admin_invite", targetId: inv.id, after: { role, email: e } }, tx);
  });
}

export async function cancelAdminInvite(actor: AdminActor, id: string) {
  const actorRole = requirePermission(actor, "admins.manage");
  await db.transaction(async (tx) => {
    const [row] = await tx.update(adminInvites).set({ revokedAt: new Date() }).where(and(eq(adminInvites.id, id), isNull(adminInvites.acceptedAt), isNull(adminInvites.revokedAt))).returning();
    if (!row) throw new DomainError("That invitation is no longer open.");
    await audit({ actorId: actor.id, actorRole, action: "admin.invite_cancelled", targetType: "admin_invite", targetId: id, before: { role: row.role } }, tx);
  });
}

export async function permissionOverridesFor(userId: string) {
  return db.select().from(adminPermissionOverrides).where(eq(adminPermissionOverrides.userId, userId));
}

/** Make an account an admin, by email. With no confirmed account yet, the access waits as an invitation (returns null). */
export async function assignAdminByEmail(actor: AdminActor, email: string, role: AdminRole) {
  requirePermission(actor, "admins.manage");
  const u = await db.query.users.findFirst({ where: sql`lower(${users.email}) = ${email.trim().toLowerCase()}` });
  if (!u || u.deletedAt || !u.emailVerifiedAt) {
    if (role === "super") throw new DomainError("A Super Admin needs a confirmed account first. Ask the person to register, then assign the role.");
    await inviteAdmin(actor, email, role);
    return null;
  }
  await setAdminRole(actor, u.id, role);
  return u;
}

export async function setPermissionOverride(actor: AdminActor, userId: string, permission: Permission, mode: "grant" | "revoke" | "default") {
  const role = requirePermission(actor, "admins.manage");
  if (userId === actor.id) throw new DomainError("You cannot change your own permissions.");
  if (!(permission in PERMISSIONS)) throw new DomainError("Unknown permission.");
  if (permission === "admins.manage") throw new DomainError("Managing admins stays with the Super Admin and cannot be delegated.");
  return db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!target?.adminRole) throw new DomainError("That user is not an admin.");
    if (target.adminRole === "super") throw new DomainError("A Super Admin always has every permission.");
    const before = await tx.query.adminPermissionOverrides.findFirst({ where: and(eq(adminPermissionOverrides.userId, userId), eq(adminPermissionOverrides.permission, permission)) });
    if (mode === "default") {
      await tx.delete(adminPermissionOverrides).where(and(eq(adminPermissionOverrides.userId, userId), eq(adminPermissionOverrides.permission, permission)));
    } else {
      await tx
        .insert(adminPermissionOverrides)
        .values({ userId, permission, granted: mode === "grant", setBy: actor.id })
        .onConflictDoUpdate({ target: [adminPermissionOverrides.userId, adminPermissionOverrides.permission], set: { granted: mode === "grant", setBy: actor.id, setAt: new Date() } });
    }
    await audit({ actorId: actor.id, actorRole: role, action: `admin.permission.${mode}`, targetType: "user", targetId: userId, before: before ? { permission, granted: before.granted } : { permission, granted: "role default" }, after: { permission, mode } }, tx);
  });
}

/** Sign out admins: one admin, or every admin except the caller (emergency). */
export async function revokeAdminSessions(actor: AdminActor, scope: { userId: string } | "all_other_admins") {
  const role = requirePermission(actor, scope === "all_other_admins" ? "emergency.control" : "admins.manage");
  return db.transaction(async (tx) => {
    let n = 0;
    if (scope === "all_other_admins") {
      const admins = await tx.select({ id: users.id }).from(users).where(and(isNotNull(users.adminRole), ne(users.id, actor.id)));
      if (admins.length) n = (await tx.delete(sessions).where(inArray(sessions.userId, admins.map((a) => a.id))).returning({ id: sessions.id })).length;
    } else {
      if (scope.userId === actor.id) throw new DomainError("Use Sign out on your own devices instead.");
      n = (await tx.delete(sessions).where(eq(sessions.userId, scope.userId)).returning({ id: sessions.id })).length;
    }
    await audit({ actorId: actor.id, actorRole: role, action: "admin.sessions_revoked", targetType: scope === "all_other_admins" ? "platform" : "user", targetId: scope === "all_other_admins" ? "admins" : scope.userId, after: { sessionsRevoked: n } }, tx);
    return n;
  });
}

export async function resetAdminMfa(actor: AdminActor, userId: string, reason: string) {
  requirePermission(actor, "admins.manage");
  if (userId === actor.id) throw new DomainError("Turn off your own two-step sign-in from Security instead.");
  const u = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!u?.adminRole) throw new DomainError("That user is not an admin.");
  await disableTotp(actor.id, userId, reason);
  await db.delete(sessions).where(eq(sessions.userId, userId));
  await notify({ userId, type: "account.admin", title: "Your two-step sign-in was reset", body: "A Super Admin reset your two-step sign-in. Set it up again the next time you open the admin area.", href: "/security/two-step", dedupeKey: `mfa-reset:${userId}:${Date.now()}` });
}

/* ------------------------------------------------------------------ */
/* User notes and risk flags                                           */
/* ------------------------------------------------------------------ */

export async function addAdminNote(actor: AdminActor, subjectUserId: string, body: string) {
  const role = requirePermission(actor, "users.notes");
  const text = body.trim();
  if (text.length < 2) throw new DomainError("Write a note first.");
  await db.transaction(async (tx) => {
    const [n] = await tx.insert(adminNotes).values({ subjectUserId, authorId: actor.id, body: text.slice(0, 4000) }).returning();
    await audit({ actorId: actor.id, actorRole: role, action: "admin.user.note_added", targetType: "user", targetId: subjectUserId, after: { noteId: n.id } }, tx);
  });
}

export async function listAdminNotes(subjectUserId: string) {
  return db
    .select({ note: adminNotes, author: { id: users.id, fullName: users.fullName, email: users.email } })
    .from(adminNotes)
    .leftJoin(users, eq(users.id, adminNotes.authorId))
    .where(eq(adminNotes.subjectUserId, subjectUserId))
    .orderBy(desc(adminNotes.createdAt))
    .limit(100);
}

export async function setUserFlag(actor: AdminActor, userId: string, reason: string | null) {
  const role = requirePermission(actor, "users.notes");
  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!u) throw new DomainError("User not found.");
    if (reason && reason.trim().length < 5) throw new DomainError("Give a reason (at least 5 characters).");
    await tx.update(users).set({ flaggedAt: reason ? new Date() : null, flagReason: reason?.trim() ?? null, updatedAt: new Date() }).where(eq(users.id, userId));
    await audit({ actorId: actor.id, actorRole: role, action: reason ? "admin.user.flagged" : "admin.user.unflagged", targetType: "user", targetId: userId, before: { flagReason: u.flagReason }, after: { flagReason: reason } }, tx);
  });
}

export async function userSessions(userId: string) {
  return db.select({ id: sessions.id, createdAt: sessions.createdAt, expiresAt: sessions.expiresAt, ip: sessions.ip, userAgent: sessions.userAgent, mfaVerifiedAt: sessions.mfaVerifiedAt }).from(sessions).where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date()))).orderBy(desc(sessions.createdAt)).limit(20);
}

export async function userSubscriptions(userId: string) {
  return db
    .select({ sub: subscriptions, grantedByEmail: users.email })
    .from(subscriptions)
    .leftJoin(users, eq(users.id, subscriptions.grantedBy))
    .where(eq(subscriptions.tutorId, userId))
    .orderBy(desc(subscriptions.createdAt))
    .limit(30);
}

/* ------------------------------------------------------------------ */
/* Premium access                                                      */
/* ------------------------------------------------------------------ */

export type GrantSource = "admin_grant" | "complimentary" | "promotional";

/**
 * Grant premium to one or many tutors without payment. `days: null` = lifetime. A grant never
 * shortens paid time: it starts when the tutor's current active period ends (or now).
 * Returns per-email results so a bulk grant can report partial success.
 */
export async function grantPremium(
  actor: AdminActor,
  input: { emails: string[]; planCode: Exclude<PlanCode, "free">; days: number | null; source: GrantSource; reason: string; startNow?: boolean },
) {
  const role = requirePermission(actor, "premium.grant");
  await assertFeature("premium", { isAdmin: true });
  const reason = input.reason.trim();
  if (reason.length < 5) throw new DomainError("Give a reason (at least 5 characters).");
  if (input.days !== null && (!Number.isInteger(input.days) || input.days < 1 || input.days > 3650)) throw new DomainError("Duration must be between 1 and 3650 days, or lifetime.");
  const emails = [...new Set(input.emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) throw new DomainError("Add at least one email address.");
  if (emails.length > 200) throw new DomainError("Grant to at most 200 accounts at a time.");
  const results: { email: string; ok: boolean; message: string }[] = [];
  for (const email of emails) {
    const u = await db.query.users.findFirst({ where: sql`lower(${users.email}) = ${email}` });
    if (!u || u.deletedAt) {
      results.push({ email, ok: false, message: "No account with this email." });
      continue;
    }
    const tp = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, u.id) });
    if (!tp) {
      results.push({ email, ok: false, message: "Not a tutor (premium plans are for tutors)." });
      continue;
    }
    await db.transaction(async (tx) => {
      const current = await getActiveSubscription(u.id, tx);
      const startsAt = !input.startNow && current && current.endsAt > new Date() && !current.lifetime ? current.endsAt : new Date();
      const endsAt = input.days === null ? LIFETIME_END : addDays(startsAt, input.days);
      const [row] = await tx
        .insert(subscriptions)
        .values({ tutorId: u.id, planCode: input.planCode, status: "active", source: input.source, startsAt, endsAt, grantReason: reason, grantedBy: actor.id, lifetime: input.days === null })
        .returning();
      await audit({ actorId: actor.id, actorRole: role, action: "admin.premium.granted", targetType: "subscription", targetId: row.id, after: { tutorId: u.id, email, planCode: input.planCode, source: input.source, days: input.days ?? "lifetime", startsAt, endsAt, reason } }, tx);
      const planName = input.planCode === "premium_plus" ? "Premium+" : "Premium";
      await notify({ userId: u.id, type: "subscription.promo", title: `You've been given ${planName}`, body: `${input.days === null ? "Lifetime access" : `${input.days} days`} of ${planName}, starting ${startsAt.toDateString()}. ${reason}`, href: "/tutor/subscription", dedupeKey: `premium-grant:${row.id}` }, tx);
    });
    results.push({ email, ok: true, message: "Granted." });
  }
  return results;
}

export async function extendSubscription(actor: AdminActor, subscriptionId: string, days: number, reason: string) {
  const role = requirePermission(actor, "subscriptions.manage");
  await assertFeature("premium", { isAdmin: true });
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new DomainError("Extend by 1 to 3650 days.");
  if (reason.trim().length < 5) throw new DomainError("Give a reason (at least 5 characters).");
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(subscriptions).where(eq(subscriptions.id, subscriptionId)).for("update");
    if (!s) throw new DomainError("Subscription not found.");
    if (s.lifetime) throw new DomainError("This is lifetime access; it has no end date to extend.");
    if (s.status !== "active" && s.status !== "expired") throw new DomainError(`A ${s.status} subscription cannot be extended. Grant a new one instead.`);
    const base = s.endsAt > new Date() ? s.endsAt : new Date();
    const endsAt = addDays(base, days);
    await tx.update(subscriptions).set({ endsAt, status: "active" }).where(eq(subscriptions.id, s.id));
    await audit({ actorId: actor.id, actorRole: role, action: "admin.subscription.extended", targetType: "subscription", targetId: s.id, before: { endsAt: s.endsAt, status: s.status }, after: { endsAt, days, reason } }, tx);
    await notify({ userId: s.tutorId, type: "subscription.active", title: "Your plan was extended", body: `Your plan now runs until ${endsAt.toDateString()}.`, href: "/tutor/subscription", dedupeKey: `sub-extend:${s.id}:${endsAt.getTime()}` }, tx);
    return endsAt;
  });
}

export async function scheduleSubscriptionEnd(actor: AdminActor, subscriptionId: string, endsAt: Date, reason: string) {
  const role = requirePermission(actor, "subscriptions.manage");
  if (Number.isNaN(endsAt.getTime()) || endsAt <= new Date()) throw new DomainError("Pick a date in the future (to end it now, use Revoke).");
  if (reason.trim().length < 5) throw new DomainError("Give a reason (at least 5 characters).");
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(subscriptions).where(eq(subscriptions.id, subscriptionId)).for("update");
    if (!s || s.status !== "active") throw new DomainError("Only an active subscription can be rescheduled.");
    if (s.source === "paid" && endsAt < s.endsAt) throw new DomainError("Paid time cannot be shortened here. Refund it through Payments, then revoke.");
    await tx.update(subscriptions).set({ endsAt, lifetime: false }).where(eq(subscriptions.id, s.id));
    await audit({ actorId: actor.id, actorRole: role, action: "admin.subscription.end_scheduled", targetType: "subscription", targetId: s.id, before: { endsAt: s.endsAt, lifetime: s.lifetime }, after: { endsAt, reason } }, tx);
  });
}

export async function premiumOverview() {
  const now = new Date();
  const active = and(eq(subscriptions.status, "active"), lte(subscriptions.startsAt, now), gt(subscriptions.endsAt, now));
  const [bySource, rows] = await Promise.all([
    db.select({ source: subscriptions.source, plan: subscriptions.planCode, n: count() }).from(subscriptions).where(active).groupBy(subscriptions.source, subscriptions.planCode),
    db
      .select({ sub: subscriptions, tutorEmail: users.email, tutorName: users.fullName, grantedBy: sql<string | null>`(select email from ${users} g where g.id = ${subscriptions.grantedBy})` })
      .from(subscriptions)
      .innerJoin(users, eq(users.id, subscriptions.tutorId))
      .where(active)
      .orderBy(desc(subscriptions.createdAt))
      .limit(100),
  ]);
  return { bySource, rows };
}

/* ---- activation codes ---- */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

function newCode() {
  const bytes = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `TLNG-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

function hashCode(code: string) {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}

/** Creates codes and returns the plaintext ONCE (only hashes are stored). */
export async function createPremiumCodes(
  actor: AdminActor,
  input: { planCode: Exclude<PlanCode, "free">; days: number | null; count: number; maxRedemptions: number; expiresAt: Date | null; label: string },
) {
  const role = requirePermission(actor, "premium.grant");
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 100) throw new DomainError("Create between 1 and 100 codes at a time.");
  if (!Number.isInteger(input.maxRedemptions) || input.maxRedemptions < 1 || input.maxRedemptions > 10_000) throw new DomainError("Uses per code must be between 1 and 10,000.");
  if (input.days !== null && (!Number.isInteger(input.days) || input.days < 1 || input.days > 3650)) throw new DomainError("Duration must be 1 to 3650 days, or lifetime.");
  if (input.expiresAt && input.expiresAt <= new Date()) throw new DomainError("The code expiry must be in the future.");
  const codes: string[] = [];
  await db.transaction(async (tx) => {
    for (let i = 0; i < input.count; i++) {
      const code = newCode();
      codes.push(code);
      await tx.insert(premiumCodes).values({ codeHash: hashCode(code), hint: code.slice(-4), planCode: input.planCode, durationDays: input.days, maxRedemptions: input.maxRedemptions, expiresAt: input.expiresAt, label: input.label.trim().slice(0, 120) || null, createdBy: actor.id });
    }
    await audit({ actorId: actor.id, actorRole: role, action: "admin.premium.codes_created", targetType: "premium_code", targetId: "batch", after: { count: input.count, planCode: input.planCode, days: input.days ?? "lifetime", maxRedemptions: input.maxRedemptions, expiresAt: input.expiresAt, label: input.label } }, tx);
  });
  return codes;
}

export async function listPremiumCodes() {
  return db
    .select({ code: premiumCodes, createdByEmail: users.email })
    .from(premiumCodes)
    .leftJoin(users, eq(users.id, premiumCodes.createdBy))
    .orderBy(desc(premiumCodes.createdAt))
    .limit(200);
}

export async function revokePremiumCode(actor: AdminActor, codeId: string) {
  const role = requirePermission(actor, "premium.grant");
  const [row] = await db.update(premiumCodes).set({ revokedAt: new Date() }).where(and(eq(premiumCodes.id, codeId), isNull(premiumCodes.revokedAt))).returning();
  if (!row) throw new DomainError("Code not found or already revoked.");
  await audit({ actorId: actor.id, actorRole: role, action: "admin.premium.code_revoked", targetType: "premium_code", targetId: codeId, after: { hint: row.hint } });
}

/** Tutor redeems an activation code. Each account can redeem a given code once. */
export async function redeemPremiumCode(userId: string, rawCode: string) {
  await assertFeature("premium");
  const code = rawCode.trim().toUpperCase();
  if (!/^TLNG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new DomainError("That doesn't look like an activation code (TLNG-XXXX-XXXX-XXXX).");
  await assertCan(userId, "package.select_plan");
  return db.transaction(async (tx) => {
    const tp = await tx.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, userId) });
    if (!tp) throw new DomainError("Activation codes are for tutor plans. Add the tutor role first.");
    const [c] = await tx.select().from(premiumCodes).where(eq(premiumCodes.codeHash, hashCode(code))).for("update");
    if (!c || c.revokedAt) throw new DomainError("This code is not valid.");
    if (c.expiresAt && c.expiresAt <= new Date()) throw new DomainError("This code has expired.");
    if (c.redeemedCount >= c.maxRedemptions) throw new DomainError("This code has already been used.");
    const dup = await tx.query.premiumCodeRedemptions.findFirst({ where: and(eq(premiumCodeRedemptions.codeId, c.id), eq(premiumCodeRedemptions.userId, userId)) });
    if (dup) throw new DomainError("You have already used this code.");
    const current = await getActiveSubscription(userId, tx);
    const startsAt = current && current.endsAt > new Date() && !current.lifetime ? current.endsAt : new Date();
    const endsAt = c.durationDays === null ? LIFETIME_END : addDays(startsAt, c.durationDays);
    const [sub] = await tx
      .insert(subscriptions)
      .values({ tutorId: userId, planCode: c.planCode, status: "active", source: "activation_code", startsAt, endsAt, grantReason: `Activation code …${c.hint}${c.label ? ` (${c.label})` : ""}`, grantedBy: c.createdBy, lifetime: c.durationDays === null })
      .returning();
    await tx.update(premiumCodes).set({ redeemedCount: c.redeemedCount + 1 }).where(eq(premiumCodes.id, c.id));
    await tx.insert(premiumCodeRedemptions).values({ codeId: c.id, userId, subscriptionId: sub.id });
    await audit({ actorId: userId, action: "subscription.code_redeemed", targetType: "subscription", targetId: sub.id, after: { codeId: c.id, planCode: c.planCode, startsAt, endsAt } }, tx);
    return sub;
  });
}

/* ------------------------------------------------------------------ */
/* Emergency controls                                                  */
/* ------------------------------------------------------------------ */

export const EMERGENCY_KEYS = ["emergency.payments_disabled", "emergency.premium_frozen", "emergency.registrations_closed", "emergency.maintenance_mode"] as const;
export type EmergencyKey = (typeof EMERGENCY_KEYS)[number];

export async function setEmergencySwitch(actor: AdminActor, key: EmergencyKey | "emergency.disabled_features" | "emergency.maintenance_message", value: boolean | string, reason: string) {
  const role = requirePermission(actor, "emergency.control");
  if (reason.trim().length < 5) throw new DomainError("Give a reason (at least 5 characters).");
  await setSetting(key as SettingKey, value, actor.id);
  await audit({ actorId: actor.id, actorRole: role, action: "emergency.switch", targetType: "setting", targetId: key, after: { value, reason } });
}

/** One-tap lockdown: pause payments, premium and sign-ups, maintenance on, sign out every other admin. */
export async function securityLockdown(actor: AdminActor, reason: string) {
  const role = requirePermission(actor, "emergency.control");
  if (reason.trim().length < 5) throw new DomainError("Give a reason (at least 5 characters).");
  for (const k of EMERGENCY_KEYS) await setSetting(k, true, actor.id);
  const n = await revokeAdminSessions(actor, "all_other_admins");
  await audit({ actorId: actor.id, actorRole: role, action: "emergency.lockdown", targetType: "platform", targetId: "lockdown", after: { reason, adminSessionsRevoked: n } });
  return n;
}

export async function liftLockdown(actor: AdminActor, reason: string) {
  const role = requirePermission(actor, "emergency.control");
  for (const k of EMERGENCY_KEYS) await setSetting(k, false, actor.id);
  await audit({ actorId: actor.id, actorRole: role, action: "emergency.lockdown_lifted", targetType: "platform", targetId: "lockdown", after: { reason } });
}

/* ------------------------------------------------------------------ */
/* Command centre                                                      */
/* ------------------------------------------------------------------ */

export async function recentAdminActivity(limit = 15) {
  return db
    .select({ entry: auditLogs, actorEmail: users.email, actorName: users.fullName })
    .from(auditLogs)
    .innerJoin(users, eq(users.id, auditLogs.actorId))
    .where(isNotNull(users.adminRole))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
}

export async function securityEvents(limit = 25) {
  return db
    .select()
    .from(auditLogs)
    .where(sql`${auditLogs.action} like 'security.%' or ${auditLogs.action} like 'emergency.%'`)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
}

export function roleLabel(role: AdminRole | null | undefined) {
  return role ? ADMIN_ROLE_LABELS[role] : "—";
}
