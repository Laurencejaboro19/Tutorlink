import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { accountRequests, oneTimeTokens, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { consumeOneTimeToken, issueOneTimeToken, verifyPassword, type CurrentUser } from "@/lib/auth";
import { APP_NAME, supportContactText } from "@/lib/brand";
import { appUrl, sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { isIdentityChecked, syncVerification, verificationState, type RoleState } from "./access";
import { requirePermission, type AdminActor } from "./admin";
import { getSelfLearner, listWards, saveSelfDateOfBirth } from "./learners";
import { getTutorProfile } from "./tutor-profile";

/**
 * The Profile page: one record per person (users, plus the learning and tutoring records that
 * already exist). Three things are kept apart on purpose: having an account, having filled in the
 * profile, and having been verified by our team. Filling everything in never verifies anybody.
 */

/* ------------------------------------------------------------------ */
/* Completion                                                          */
/* ------------------------------------------------------------------ */

export type ProfileStep = { group: "Photo" | "Personal details" | "Contact details" | "Your role" | "Verification"; label: string; done: boolean; href: string };
export type Completion = { percent: number; steps: ProfileStep[]; missing: ProfileStep[] };

export async function profileCompletion(user: CurrentUser, verification?: RoleState[]): Promise<Completion> {
  const [self, wards, tutor, states] = await Promise.all([
    getSelfLearner(user.id),
    user.isGuardian ? listWards(user.id) : [],
    user.isTutor ? getTutorProfile(user.id) : null,
    verification ?? verificationState(user),
  ]);
  const steps: ProfileStep[] = [
    { group: "Photo", label: "Add a photo", done: !!user.avatarUrl, href: "/profile#photo" },
    { group: "Personal details", label: "Choose a display name", done: !!user.displayName, href: "/profile#personal" },
    { group: "Personal details", label: "Add your date of birth", done: !!self?.dateOfBirth, href: "/profile#personal" },
    { group: "Contact details", label: "Confirm your email address", done: !!user.emailVerifiedAt, href: "/profile#contact" },
    { group: "Contact details", label: "Add your phone number", done: !!user.phone, href: "/profile#contact" },
    { group: "Contact details", label: "Set your location", done: !!user.cityId, href: "/profile#location" },
  ];
  if (user.isGuardian) {
    steps.push({ group: "Your role", label: "Add a child or ward", done: wards.length > 0, href: "/dashboard/learners" });
    if (wards.length) steps.push({ group: "Your role", label: "Give your consent for each child", done: wards.every((w) => w.consented), href: "/dashboard/learners" });
  } else if (user.isStudent) {
    steps.push({ group: "Your role", label: "Say what you are studying", done: !!(self?.educationLevelId || self?.institution), href: "/profile#learning" });
  }
  if (tutor) {
    const p = tutor.profile;
    steps.push(
      { group: "Your role", label: "Write your headline and bio", done: !!p?.headline && !!p?.bio, href: "/tutor/profile#profile" },
      { group: "Your role", label: "Pick the subjects you teach", done: tutor.subjects.length > 0, href: "/tutor/profile#profile" },
      { group: "Your role", label: "Add a qualification", done: tutor.qualifications.length > 0, href: "/tutor/profile#qualifications" },
    );
  }
  if (states.length) steps.push({ group: "Verification", label: "Send your verification", done: states.every((s) => !["not_started", "needs_info", "rejected", "expired"].includes(s.status)), href: "/verify" });
  const done = steps.filter((s) => s.done).length;
  return { percent: Math.round((done / steps.length) * 100), steps, missing: steps.filter((s) => !s.done) };
}

/* ------------------------------------------------------------------ */
/* Name and date of birth                                              */
/* ------------------------------------------------------------------ */

export type PersonalInput = { fullName: string; displayName: string; dateOfBirth: string | null };

export async function savePersonal(userId: string, input: PersonalInput) {
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  await db.transaction(async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    const self = await getSelfLearner(userId);
    const dob = input.dateOfBirth || null;
    const changesIdentity = fullName !== u.fullName || dob !== (self?.dateOfBirth ?? null);
    // Adding a date of birth that was never given is not a change to what was checked.
    if (changesIdentity && (fullName !== u.fullName || self?.dateOfBirth) && (await isIdentityChecked(userId, tx))) {
      throw new DomainError("Your identity has been checked, so your full name and date of birth change only after a review. Use “Ask for a correction”.", "identity_locked");
    }
    await tx.update(users).set({ fullName, displayName: input.displayName.trim(), updatedAt: new Date() }).where(eq(users.id, userId));
    if (dob !== (self?.dateOfBirth ?? null)) await saveSelfDateOfBirth(tx, userId, fullName, dob);
    await audit({ actorId: userId, action: "profile.personal_updated", targetType: "user", targetId: userId, before: { fullName: u.fullName, displayName: u.displayName }, after: { fullName, displayName: input.displayName.trim(), dateOfBirthChanged: dob !== (self?.dateOfBirth ?? null) } }, tx);
  });
}

export async function openRequest(userId: string, kind: "identity_change" | "deletion" | "deactivation" | "data_copy") {
  return (await db.query.accountRequests.findFirst({ where: and(eq(accountRequests.userId, userId), eq(accountRequests.kind, kind), eq(accountRequests.status, "open")) })) ?? null;
}
export async function lastIdentityDecision(userId: string) {
  return (await db.query.accountRequests.findFirst({ where: and(eq(accountRequests.userId, userId), eq(accountRequests.kind, "identity_change")), orderBy: desc(accountRequests.createdAt) })) ?? null;
}

/** A checked name or date of birth is corrected by our team, never by the form. Asking changes nothing by itself. */
export async function askIdentityChange(userId: string, input: { fullName: string; dateOfBirth: string | null; reason: string }) {
  if (!(await rateLimit(`identity-change:${userId}`, 5, 86_400))) throw new DomainError("You have asked several times today. Try again tomorrow.");
  const [u, self] = await Promise.all([db.query.users.findFirst({ where: eq(users.id, userId) }), getSelfLearner(userId)]);
  if (!u) throw new DomainError("Account not found.");
  if (!(await isIdentityChecked(userId))) throw new DomainError("Your identity has not been checked yet, so you can change these details yourself.");
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  const details: Record<string, string | null> = {};
  if (fullName !== u.fullName) details.fullName = fullName;
  if (input.dateOfBirth && input.dateOfBirth !== self?.dateOfBirth) details.dateOfBirth = input.dateOfBirth;
  if (!Object.keys(details).length) throw new DomainError("Change your name or date of birth first, then send the request.");
  await db.transaction(async (tx) => {
    await tx.update(accountRequests).set({ status: "cancelled", handledAt: new Date() }).where(and(eq(accountRequests.userId, userId), eq(accountRequests.kind, "identity_change"), eq(accountRequests.status, "open")));
    const [r] = await tx.insert(accountRequests).values({ userId, kind: "identity_change", details, reason: input.reason.trim() }).returning({ id: accountRequests.id });
    await audit({ actorId: userId, action: "profile.identity_change_asked", targetType: "account_request", targetId: r.id, after: { fields: Object.keys(details) } }, tx);
  });
}

export async function cancelIdentityChange(userId: string) {
  await db.update(accountRequests).set({ status: "cancelled", handledAt: new Date() }).where(and(eq(accountRequests.userId, userId), eq(accountRequests.kind, "identity_change"), eq(accountRequests.status, "open")));
}

export async function listIdentityChanges(actor: AdminActor) {
  requirePermission(actor, "verification.review");
  return db
    .select({ r: accountRequests, name: users.fullName, email: users.email, dateOfBirth: sql<string | null>`(select l.date_of_birth::text from learners l where l.user_id = ${users.id} and l.kind = 'self' limit 1)` })
    .from(accountRequests)
    .innerJoin(users, eq(users.id, accountRequests.userId))
    .where(and(eq(accountRequests.kind, "identity_change"), eq(accountRequests.status, "open")))
    .orderBy(asc(accountRequests.createdAt));
}

/** Corrects the details on the account. The verification itself, its documents and its dates stay as they were. */
export async function decideIdentityChange(actor: AdminActor, id: string, approve: boolean, note: string) {
  const role = requirePermission(actor, "verification.review");
  if (!approve && note.trim().length < 5) throw new DomainError("Say why, so the person knows what to send.");
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(accountRequests).where(and(eq(accountRequests.id, id), eq(accountRequests.kind, "identity_change"))).for("update");
    if (!r) throw new DomainError("Request not found.", "not_found");
    if (r.status !== "open") throw new DomainError("This request has already been answered.");
    if (r.userId === actor.id) throw new DomainError("Someone else has to review your own request.");
    const [u] = await tx.select().from(users).where(eq(users.id, r.userId)).for("update");
    if (!u || u.deletedAt) throw new DomainError("This account is closed.");
    if (approve) {
      const fullName = r.details.fullName ?? u.fullName;
      if (r.details.fullName) await tx.update(users).set({ fullName, updatedAt: new Date() }).where(eq(users.id, u.id));
      if (r.details.dateOfBirth) await saveSelfDateOfBirth(tx, u.id, fullName, r.details.dateOfBirth);
    }
    await tx.update(accountRequests).set({ status: approve ? "done" : "declined", decisionNote: note.trim() || null, handledBy: actor.id, handledAt: new Date() }).where(eq(accountRequests.id, id));
    await audit({ actorId: actor.id, actorRole: role, action: approve ? "admin.identity_change.approved" : "admin.identity_change.declined", targetType: "user", targetId: u.id, before: r.details.fullName ? { fullName: u.fullName } : undefined, after: { ...r.details, note: note.trim() || null } }, tx);
    await notify({ userId: u.id, type: "account.identity_change", title: approve ? "Your details were corrected" : "We could not make that correction", body: approve ? "Your new details are on your profile. Your verification is not affected." : note.trim(), href: "/profile#personal", dedupeKey: `identity-change:${id}` }, tx);
  });
}

/* ------------------------------------------------------------------ */
/* Email address                                                       */
/* ------------------------------------------------------------------ */

/** The address changes only when the link sent to the new one is opened, so a typing mistake locks nobody out. */
export async function startEmailChange(user: CurrentUser, newEmail: string, password: string) {
  if (!(await rateLimit(`email-change:${user.id}`, 5, 3600))) throw new DomainError("Too many attempts. Please wait an hour and try again.");
  if (!(await verifyPassword(user.passwordHash, password))) throw new DomainError("Your password is not correct.");
  if (newEmail === user.email.toLowerCase()) throw new DomainError("That is already your email address.");
  if (await db.query.users.findFirst({ where: sql`lower(${users.email}) = ${newEmail}`, columns: { id: true } })) throw new DomainError("Another account already uses that address.");
  await db.transaction(async (tx) => {
    // Only the newest link works.
    await tx.update(oneTimeTokens).set({ usedAt: new Date() }).where(and(eq(oneTimeTokens.userId, user.id), eq(oneTimeTokens.purpose, "change_email"), sql`${oneTimeTokens.usedAt} is null`));
    await tx.update(users).set({ pendingEmail: newEmail, updatedAt: new Date() }).where(eq(users.id, user.id));
    await audit({ actorId: user.id, action: "account.email_change_started", targetType: "user", targetId: user.id }, tx);
  });
  const link = appUrl(`/confirm-email?token=${await issueOneTimeToken(user.id, "change_email", 60 * 24)}`);
  return sendEmail({
    to: newEmail,
    subject: `Confirm your new ${APP_NAME} email`,
    text: `Confirm this address for your ${APP_NAME} account: ${link} (valid 24 hours). If you did not ask for this, ignore this email and nothing changes.`,
    html: `<p>Confirm this address for your ${APP_NAME} account.</p><p><a href="${escapeHtml(link)}">Confirm my new email</a> (valid 24 hours).</p><p>If you did not ask for this, ignore this email and nothing changes.</p>`,
    debugLink: link,
  });
}

export async function cancelEmailChange(userId: string) {
  await db.transaction(async (tx) => {
    await tx.update(users).set({ pendingEmail: null, updatedAt: new Date() }).where(eq(users.id, userId));
    await tx.update(oneTimeTokens).set({ usedAt: new Date() }).where(and(eq(oneTimeTokens.userId, userId), eq(oneTimeTokens.purpose, "change_email"), sql`${oneTimeTokens.usedAt} is null`));
  });
}

export async function confirmEmailChange(token: string): Promise<{ ok: boolean; message: string }> {
  const userId = await consumeOneTimeToken(token, "change_email");
  if (!userId) return { ok: false, message: "This link is no longer valid. Ask for a new one on your Profile page." };
  const out = await db
    .transaction(async (tx) => {
      const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
      if (!u?.pendingEmail || u.deletedAt || u.status !== "active") return null;
      await tx.update(users).set({ email: u.pendingEmail, pendingEmail: null, emailVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, userId));
      // A reset link sent to the old address must not open the account any more.
      await tx.update(oneTimeTokens).set({ usedAt: new Date() }).where(and(eq(oneTimeTokens.userId, userId), sql`${oneTimeTokens.usedAt} is null`));
      await syncVerification(tx, userId, { actorId: userId });
      await audit({ actorId: userId, action: "account.email_changed", targetType: "user", targetId: userId, before: { email: u.email }, after: { email: u.pendingEmail } }, tx);
      return u;
    })
    .catch((e) => {
      if (((e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code) === "23505") return "taken" as const;
      throw e;
    });
  if (out === "taken") return { ok: false, message: "Another account has started using that address, so nothing was changed." };
  if (!out) return { ok: false, message: "There is no new address waiting to be confirmed." };
  const text = `The sign-in email of your ${APP_NAME} account was changed to another address. If this was not you, ${supportContactText()} at once.`;
  await sendEmail({ to: out.email, subject: `Your ${APP_NAME} email was changed`, text, html: `<p>${escapeHtml(text)}</p>` }).catch((e) => console.error("email change notice failed", e));
  return { ok: true, message: "Your new email address is confirmed. Use it the next time you sign in." };
}
