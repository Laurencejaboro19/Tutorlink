import "server-only";
import { and, eq, inArray, isNotNull, isNull, lt, sql, type SQL } from "drizzle-orm";
import { cache } from "react";
import { db, type Tx } from "@/db";
import { bookings, guardianConsents, learners, tutorProfiles, users, verificationEvents, verificationFeatureRules, verificationProfiles, verificationRequests, verificationRoleRequirements } from "@/db/schema";
import { notify } from "@/lib/notify";
import { DomainError } from "@/lib/result";
import { getSetting } from "@/lib/settings";
import { recomputeTutorRank } from "./ranking";
import { activeProvider } from "./services";

/**
 * Central verification service.
 *
 * Registration gives basic access; verification unlocks privileged features. Every
 * privileged operation asks `assertCan(user, feature, ctx)` here, and nothing else in the
 * code base decides whether somebody counts as verified. Database triggers
 * (drizzle/0010_verification_guards.sql) read the same rows as a second line of defence.
 *
 * Verification and subscription are separate questions: this file answers only the first.
 * Plan limits stay in server/plans.ts and server/entitlements.ts.
 */

type Exec = Tx | typeof db;

export const VERIFY_ROLES = ["tutor", "student", "guardian"] as const;
export type VerifyRole = (typeof VERIFY_ROLES)[number];
export const ROLE_LABELS: Record<VerifyRole, string> = { tutor: "Tutor", student: "Student", guardian: "Parent or guardian" };

export type AccessStatus = (typeof verificationProfiles.status.enumValues)[number];
export const ACCESS_LABELS: Record<AccessStatus, string> = {
  not_started: "Not started",
  pending: "Pending",
  under_review: "Under review",
  needs_info: "Requires additional information",
  approved: "Approved",
  rejected: "Rejected",
  suspended: "Suspended",
  expired: "Expired",
};
export const ACCESS_TONES = { not_started: "neutral", pending: "info", under_review: "info", needs_info: "warning", approved: "success", rejected: "danger", suspended: "danger", expired: "warning" } as const satisfies Record<AccessStatus, string>;

export const COMPONENTS = ["email", "phone", "identity", "liveness", "qualification", "admin_approval"] as const;
export type Component = (typeof COMPONENTS)[number];
export const COMPONENT_LABELS: Record<Component, string> = {
  email: "Email address confirmed",
  phone: "Phone number confirmed",
  identity: "Identity document checked",
  liveness: "Live camera check",
  qualification: "Academic qualification checked",
  admin_approval: "Final approval by our team",
};

/* ------------------------------------------------------------------ */
/* Feature rules                                                       */
/* ------------------------------------------------------------------ */

/** Every privileged feature, who acts in it, and what it means in plain words. */
export const FEATURES = {
  "tutor.full_profile": { label: "View complete tutor profiles", side: "client", both: false },
  "tutor.availability_view": { label: "View detailed tutor availability", side: "client", both: false },
  "booking.create": { label: "Book a tutor", side: "client", both: true },
  "chat.open": { label: "Start a conversation with a tutor", side: "client", both: true },
  "offer.negotiate": { label: "Negotiate tutoring prices", side: "either", both: true },
  "package.select_plan": { label: "Choose a tutor plan", side: "tutor", both: false },
  "package.publish": { label: "Publish tutoring services", side: "tutor", both: false },
  "availability.activate": { label: "Open booking availability", side: "tutor", both: false },
  "challenge.create": { label: "Create learning challenges", side: "tutor", both: false },
  "marketplace.buy": { label: "Buy educational materials", side: "any", both: false },
  "marketplace.sell": { label: "Sell educational materials", side: "tutor", both: false },
} as const;
export type Feature = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as Feature[];
export type Requirement = "none" | "actor" | "both";

/** Rules are read on every check (they are a handful of rows); memoised per request only. */
export const featureRules = cache(async (): Promise<Record<Feature, Requirement>> => loadRules(db));
async function loadRules(exec: Exec): Promise<Record<Feature, Requirement>> {
  const rows = await exec.select().from(verificationFeatureRules);
  const map = new Map(rows.map((r) => [r.feature, r.requirement as Requirement]));
  return Object.fromEntries(FEATURE_KEYS.map((k) => [k, map.get(k) ?? "actor"])) as Record<Feature, Requirement>;
}

export async function roleRequirements(exec: Exec = db): Promise<Record<VerifyRole, Component[]>> {
  const rows = await exec.select().from(verificationRoleRequirements).where(eq(verificationRoleRequirements.required, true));
  const out: Record<VerifyRole, Component[]> = { tutor: [], student: [], guardian: [] };
  for (const c of COMPONENTS) for (const r of rows) if (r.component === c) out[r.role].push(c);
  return out;
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

export type ComponentState = { key: Component; label: string; required: boolean; state: "done" | "review" | "todo" | "problem"; note?: string | null; rejected?: boolean };
export type RoleState = {
  role: VerifyRole;
  status: AccessStatus;
  approved: boolean;
  reason: string | null;
  approvedAt: Date | null;
  expiresAt: Date | null;
  components: ComponentState[];
};

type ProfileRow = typeof verificationProfiles.$inferSelect;

/** Stored status with expiry applied at the moment of reading, so a lapse never needs a job to bite. */
export function effectiveStatus(p: Pick<ProfileRow, "status" | "expiresAt"> | null | undefined, now = new Date()): AccessStatus {
  if (!p) return "not_started";
  return p.status === "approved" && p.expiresAt && p.expiresAt <= now ? "expired" : p.status;
}

export function rolesOf(u: { isTutor: boolean; isStudent: boolean; isGuardian: boolean }): VerifyRole[] {
  const out: VerifyRole[] = [];
  if (u.isTutor) out.push("tutor");
  if (u.isStudent) out.push("student");
  if (u.isGuardian) out.push("guardian");
  return out;
}

async function componentStates(exec: Exec, userId: string, role: VerifyRole, required: Component[]): Promise<ComponentState[]> {
  const [u] = await exec.select({ emailVerifiedAt: users.emailVerifiedAt, phoneVerifiedAt: users.phoneVerifiedAt, phone: users.phone }).from(users).where(eq(users.id, userId)).limit(1);
  const [req] = await exec
    .select()
    .from(verificationRequests)
    .where(and(eq(verificationRequests.userId, userId), eq(verificationRequests.kind, "identity"), isNotNull(verificationRequests.submittedAt)))
    .orderBy(sql`(${verificationRequests.status} = 'verified' and coalesce(${verificationRequests.expiresAt} > now(), true)) desc, ${verificationRequests.submittedAt} desc`)
    .limit(1);
  // The newest passed camera check counts even when it was a separate, later submission.
  const [live] = await exec
    .select({ id: verificationRequests.id })
    .from(verificationRequests)
    .where(and(eq(verificationRequests.userId, userId), eq(verificationRequests.kind, "identity"), eq(verificationRequests.status, "verified"), eq(verificationRequests.livenessStatus, "passed")))
    .limit(1);
  const tp = role === "tutor" ? (await exec.select({ identity: tutorProfiles.identityStatus, identityNote: tutorProfiles.identityReviewNote, qualification: tutorProfiles.qualificationStatus, qualificationNote: tutorProfiles.qualificationReviewNote }).from(tutorProfiles).where(eq(tutorProfiles.userId, userId)).limit(1))[0] : undefined;

  const texts = required.includes("phone") && !u?.phoneVerifiedAt ? await activeProvider("sms") : null;
  const lapsed = !!req && req.status === "verified" && !!req.expiresAt && req.expiresAt <= new Date();
  const open = !!req && ["under_review", "processing"].includes(req.status);
  const identity: ComponentState["state"] = lapsed ? "problem" : req?.status === "verified" || (!req && tp?.identity === "verified") ? "done" : open || (!req && tp?.identity === "pending") ? "review" : req && ["needs_info", "rejected", "suspended", "expired"].includes(req.status) ? "problem" : "todo";
  const liveness: ComponentState["state"] = live && !lapsed ? "done" : open && req!.livenessStatus !== "not_run" ? "review" : req && identity === "problem" ? "problem" : "todo";
  const qual = tp?.qualification;
  const qualification: ComponentState["state"] = qual === "verified" ? "done" : qual === "pending" ? "review" : qual === "rejected" || qual === "needs_info" ? "problem" : "todo";

  const states: Record<Exclude<Component, "admin_approval">, { state: ComponentState["state"]; note?: string | null; rejected?: boolean }> = {
    email: { state: u?.emailVerifiedAt ? "done" : "todo" },
    phone: { state: u?.phoneVerifiedAt ? "done" : u?.phone && !texts ? "review" : "todo", note: u?.phoneVerifiedAt ? null : !u?.phone ? "Add your phone number in your account." : texts ? "Confirm it with a code we text to you." : "Our team confirms your number by calling it." },
    identity: { state: identity, note: lapsed ? "Your identity check has expired. Please do it again." : (req?.reviewNote ?? tp?.identityNote ?? null), rejected: req?.status === "rejected" },
    liveness: { state: liveness, note: identity === "done" && liveness === "todo" ? "Your document is accepted. Please also do the camera check." : null },
    qualification: { state: qualification, note: tp?.qualificationNote ?? null, rejected: qual === "rejected" },
  };
  return COMPONENTS.filter((c) => required.includes(c)).map((key) =>
    key === "admin_approval" ? { key, label: COMPONENT_LABELS[key], required: true, state: "todo" as const } : { key, label: COMPONENT_LABELS[key], required: true, ...states[key] },
  );
}

function deriveOpenStatus(components: ComponentState[], needsApproval: boolean): { status: AccessStatus; reason: string | null } {
  const steps = components.filter((c) => c.key !== "admin_approval");
  const problem = steps.find((c) => c.state === "problem");
  if (problem) return { status: steps.some((c) => c.rejected) ? "rejected" : "needs_info", reason: problem.note ?? `${problem.label}: more is needed.` };
  if (steps.every((c) => c.state === "done")) return needsApproval ? { status: "under_review", reason: "Everything is in. Our team is doing the final check." } : { status: "approved", reason: null };
  const submitted = steps.filter((c) => c.key !== "email" && c.state !== "todo");
  const todo = steps.filter((c) => c.state === "todo");
  if (!submitted.length) return { status: "not_started", reason: null };
  if (!todo.length) return { status: "under_review", reason: null };
  return { status: "pending", reason: `Still to do: ${todo.map((c) => c.label.toLowerCase()).join(", ")}.` };
}

export async function setStatus(tx: Tx, p: ProfileRow, next: { status: AccessStatus; reason: string | null } & Partial<typeof verificationProfiles.$inferInsert>, actorId: string | null, note?: string | null) {
  const { status, reason, ...rest } = next;
  await tx
    .update(verificationProfiles)
    .set({ status, reason, updatedAt: new Date(), ...rest })
    .where(eq(verificationProfiles.id, p.id));
  if (p.status !== status) await tx.insert(verificationEvents).values({ userId: p.userId, role: p.role, fromStatus: p.status, toStatus: status, actorId, note: note ?? reason });
}

export async function lockProfile(tx: Tx, userId: string, role: VerifyRole): Promise<ProfileRow> {
  await tx.insert(verificationProfiles).values({ userId, role }).onConflictDoNothing();
  const [p] = await tx.select().from(verificationProfiles).where(and(eq(verificationProfiles.userId, userId), eq(verificationProfiles.role, role))).for("update");
  return p;
}

/**
 * Recompute one role's status from the evidence. Called after anything that could change it
 * (email confirmed, document submitted or decided, qualification reviewed, rules changed).
 * An approval is only ever removed here when its evidence is withdrawn; it is only ever
 * given here when the role does not need a person's final approval.
 */
export async function syncRole(tx: Tx, userId: string, role: VerifyRole, opts: { actorId?: string | null } = {}): Promise<AccessStatus> {
  const p = await lockProfile(tx, userId, role);
  if (p.status === "suspended") return "suspended";
  const required = (await roleRequirements(tx))[role];
  const comps = await componentStates(tx, userId, role, required);
  const derived = deriveOpenStatus(comps, required.includes("admin_approval"));
  if (p.status === "approved") {
    const [idv] = await tx
      .select({ status: verificationRequests.status, note: verificationRequests.reviewNote })
      .from(verificationRequests)
      .where(and(eq(verificationRequests.userId, userId), eq(verificationRequests.kind, "identity"), isNotNull(verificationRequests.submittedAt)))
      .orderBy(sql`${verificationRequests.submittedAt} desc`)
      .limit(1);
    if (idv?.status === "suspended") {
      await setStatus(tx, p, { status: "suspended", reason: idv.note ?? "Your identity check was suspended.", suspendedAt: new Date(), suspendedBy: opts.actorId ?? null }, opts.actorId ?? null);
      await onAccessLost(tx, userId, role, "suspended", idv.note);
      return "suspended";
    }
    if (p.expiresAt && p.expiresAt <= new Date()) {
      await setStatus(tx, p, { status: "expired", reason: "Your verification has expired. Please verify again." }, null);
      await onAccessLost(tx, userId, role, "expired", null);
      return "expired";
    }
    return "approved"; // Stricter rules apply when the approval is renewed, not retroactively.
  }
  if (p.heldAt && ["needs_info", "rejected"].includes(p.status) && !(await submittedSince(tx, userId, p.heldAt))) return p.status;
  if (p.status === "expired" && ["needs_info", "not_started"].includes(derived.status)) return "expired";
  if (derived.status === "approved") {
    await grantApproval(tx, p, null, null);
    return "approved";
  }
  if (p.status !== derived.status || p.reason !== derived.reason) await setStatus(tx, p, { ...derived, heldAt: null }, opts.actorId ?? null);
  return derived.status;
}

async function submittedSince(exec: Exec, userId: string, since: Date): Promise<boolean> {
  const [r] = await exec.select({
    hit: sql<boolean>`exists (select 1 from verification_requests where user_id = ${userId} and submitted_at > ${since}) or exists (select 1 from tutor_qualifications where tutor_id = ${userId} and created_at > ${since})`,
  }).from(sql`(select 1) one`);
  return r.hit;
}

/** Recompute every role a person holds. */
export async function syncVerification(tx: Tx, userId: string, opts: { actorId?: string | null } = {}) {
  const [u] = await tx.select({ isTutor: users.isTutor, isStudent: users.isStudent, isGuardian: users.isGuardian }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u) return;
  for (const role of rolesOf(u)) await syncRole(tx, userId, role, opts);
}

/** The evidence a role still lacks, ignoring the final approval itself. Empty = ready to approve. */
export async function missingFor(exec: Exec, userId: string, role: VerifyRole): Promise<ComponentState[]> {
  const required = (await roleRequirements(exec))[role];
  return (await componentStates(exec, userId, role, required)).filter((c) => c.key !== "admin_approval" && c.state !== "done");
}

export async function grantApproval(tx: Tx, p: ProfileRow, actorId: string | null, note: string | null) {
  const days = await getSetting("verification.valid_days");
  const [idv] = await tx
    .select({ expiresAt: verificationRequests.expiresAt })
    .from(verificationRequests)
    .where(and(eq(verificationRequests.userId, p.userId), eq(verificationRequests.kind, "identity"), eq(verificationRequests.status, "verified")))
    .orderBy(sql`${verificationRequests.decidedAt} desc nulls last`)
    .limit(1);
  const now = new Date();
  const byRule = new Date(now.getTime() + days * 86_400_000);
  const expiresAt = idv?.expiresAt && idv.expiresAt < byRule ? idv.expiresAt : byRule;
  await setStatus(tx, p, { status: "approved", reason: null, approvedAt: now, approvedBy: actorId, expiresAt, suspendedAt: null, suspendedBy: null, heldAt: null, relistOnReinstate: false }, actorId, note);
  if (p.role === "tutor" && p.relistOnReinstate) {
    await tx.update(tutorProfiles).set({ isListed: true, updatedAt: now }).where(eq(tutorProfiles.userId, p.userId));
  }
  if (p.role === "tutor") await recomputeTutorRank(p.userId, tx);
  const what = p.role === "tutor" ? "You can now publish packages, open your availability and choose a plan." : "You can now see full tutor profiles, message tutors and book sessions.";
  await notify({ userId: p.userId, type: "verification.approved", title: `You are verified as a ${ROLE_LABELS[p.role].toLowerCase()}`, body: what, href: p.role === "tutor" ? "/tutor" : "/tutors", dedupeKey: `access:${p.id}:approved:${now.getTime()}` }, tx);
}

/**
 * Side effects when a person stops being verified. New privileged activity stops at once
 * (every check reads the status), a tutor leaves search, and nothing that already exists is
 * cancelled: confirmed sessions, payments, chats and purchases stay as they are.
 */
export async function onAccessLost(tx: Tx, userId: string, role: VerifyRole, why: "suspended" | "expired", note: string | null) {
  let upcoming = 0;
  if (role === "tutor") {
    const [tp] = await tx.select({ isListed: tutorProfiles.isListed }).from(tutorProfiles).where(eq(tutorProfiles.userId, userId));
    if (tp?.isListed) {
      await tx.update(tutorProfiles).set({ isListed: false, updatedAt: new Date() }).where(eq(tutorProfiles.userId, userId));
      await tx.update(verificationProfiles).set({ relistOnReinstate: true }).where(and(eq(verificationProfiles.userId, userId), eq(verificationProfiles.role, role)));
    }
    upcoming = await upcomingBookings(tx, userId, "tutor");
  } else {
    upcoming = await upcomingBookings(tx, userId, "student");
  }
  const keep = upcoming ? ` Your ${upcoming} booked session${upcoming === 1 ? " goes" : "s go"} ahead as planned.` : "";
  await notify(
    {
      userId,
      type: why === "suspended" ? "verification.suspended" : "verification.expired",
      title: why === "suspended" ? `Your ${ROLE_LABELS[role].toLowerCase()} verification is suspended` : `Your ${ROLE_LABELS[role].toLowerCase()} verification has expired`,
      body: `${note ? `${note.trim()} ` : ""}${why === "suspended" ? "You can ask for a review from the Support page." : "Verify again to keep using these features."}${keep}`.trim(),
      href: why === "suspended" ? "/support" : "/verify",
      dedupeKey: `access:${userId}:${role}:${why}:${Date.now()}`,
    },
    tx,
  );
  return { upcoming };
}

export async function upcomingBookings(exec: Exec, userId: string, side: "tutor" | "student") {
  const [r] = await exec
    .select({ n: sql<number>`count(*)::int` })
    .from(bookings)
    .where(and(eq(side === "tutor" ? bookings.tutorId : bookings.studentId, userId), inArray(bookings.status, ["pending_payment", "confirmed"]), sql`${bookings.endsAt} > now()`));
  return r.n;
}

/** Everything a person's own pages need: each role's status, what is done and what comes next. */
export async function verificationState(user: { id: string; isTutor: boolean; isStudent: boolean; isGuardian: boolean }): Promise<RoleState[]> {
  const [rows, required] = await Promise.all([db.select().from(verificationProfiles).where(eq(verificationProfiles.userId, user.id)), roleRequirements()]);
  const out: RoleState[] = [];
  for (const role of rolesOf(user)) {
    const p = rows.find((r) => r.role === role);
    const components = await componentStates(db, user.id, role, required[role]);
    let status = effectiveStatus(p);
    let reason = p?.reason ?? null;
    if (!p || (!p.heldAt && ["not_started", "pending", "under_review", "needs_info", "rejected"].includes(status))) {
      const d = deriveOpenStatus(components, true);
      status = d.status;
      reason = d.reason;
    }
    const approved = status === "approved";
    for (const c of components) if (c.key === "admin_approval") c.state = approved ? "done" : status === "under_review" ? "review" : "todo";
    out.push({ role, status, approved, reason, approvedAt: p?.approvedAt ?? null, expiresAt: p?.expiresAt ?? null, components });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Decisions                                                           */
/* ------------------------------------------------------------------ */

/** Has our team accepted who this person is? Their name and date of birth then change only through a review. */
export async function isIdentityChecked(userId: string, exec: Exec = db): Promise<boolean> {
  const [row] = await exec
    .select({ yes: sql<boolean>`exists (select 1 from ${verificationProfiles} p where p.user_id = ${userId} and p.approved_at is not null) or exists (select 1 from ${verificationRequests} r where r.user_id = ${userId} and r.kind = 'identity' and r.status = 'verified')` })
    .from(sql`(select 1) one`);
  return row.yes;
}

export async function isVerified(userId: string, roles: VerifyRole[], exec: Exec = db): Promise<boolean> {
  const rows = await exec
    .select({ status: verificationProfiles.status, expiresAt: verificationProfiles.expiresAt })
    .from(verificationProfiles)
    .where(and(eq(verificationProfiles.userId, userId), inArray(verificationProfiles.role, roles)));
  return rows.some((r) => effectiveStatus(r) === "approved");
}

/** SQL condition: this tutor may take new business right now. For search and public pages. */
export function tutorAvailableSql(tutorId: SQL): SQL {
  return sql`(tl_feature_requirement('package.publish') = 'none' or tl_is_verified(${tutorId}, 'tutor'))`;
}

export type AccessContext = {
  /** The other party, for features that need both sides verified. */
  counterpartyId?: string | null;
  /** Set when acting for a ward: the actor must then be a verified guardian. */
  learnerId?: string | null;
  /** Which side of a conversation the actor is on (offers can come from either). */
  actorSide?: "tutor" | "client";
};
export type AccessDecision = { ok: true } | { ok: false; who: "actor" | "counterparty"; role: VerifyRole; message: string };

const ACTION_TEXT: Record<Feature, string> = {
  "tutor.full_profile": "see complete tutor profiles",
  "tutor.availability_view": "see tutor availability",
  "booking.create": "book a tutor",
  "chat.open": "message a tutor",
  "offer.negotiate": "agree a price",
  "package.select_plan": "choose a plan",
  "package.publish": "publish your services",
  "availability.activate": "open your availability",
  "challenge.create": "create learning challenges",
  "marketplace.buy": "buy learning materials",
  "marketplace.sell": "sell learning materials",
};

/** Paused by the person themselves in Settings, until they sign in again. */
async function isPaused(userId: string, exec: Exec) {
  return !!(await exec.query.users.findFirst({ where: and(eq(users.id, userId), isNotNull(users.deactivatedAt)), columns: { id: true } }));
}

/** The one place that answers "may this person use this feature now?". */
export async function can(userId: string, feature: Feature, ctx: AccessContext = {}, exec: Exec = db): Promise<AccessDecision> {
  if (ctx.counterpartyId && (await isPaused(ctx.counterpartyId, exec))) return { ok: false, who: "counterparty", role: "tutor", message: "This person has paused their account, so you cannot do this right now." };
  const rule = (exec === db ? await featureRules() : await loadRules(exec))[feature];
  if (rule === "none") return { ok: true };
  const f = FEATURES[feature];
  const side = f.side === "either" ? (ctx.actorSide ?? "client") : f.side;
  const forWard = ctx.learnerId ? !!(await exec.query.learners.findFirst({ where: and(eq(learners.id, ctx.learnerId), eq(learners.kind, "ward")), columns: { id: true } })) : false;
  const clientRoles: VerifyRole[] = forWard ? ["guardian"] : ["student", "guardian"];
  const actorRoles: VerifyRole[] = side === "tutor" ? ["tutor"] : side === "any" ? ["student", "guardian", "tutor"] : feature === "tutor.full_profile" || feature === "tutor.availability_view" ? ["student", "guardian", "tutor"] : clientRoles;
  if (!(await isVerified(userId, actorRoles, exec))) {
    const role = actorRoles[0];
    return { ok: false, who: "actor", role, message: `Complete your ${forWard ? "guardian " : role === "tutor" ? "tutor " : ""}verification to ${ACTION_TEXT[feature]}.` };
  }
  if (rule === "both" && ctx.counterpartyId) {
    const otherRoles: VerifyRole[] = side === "tutor" ? clientRoles : ["tutor"];
    if (!(await isVerified(ctx.counterpartyId, otherRoles, exec))) {
      return { ok: false, who: "counterparty", role: otherRoles[0], message: side === "tutor" ? "The other person is not verified right now, so this is paused until they are." : "This tutor is not verified right now, so you cannot do this yet." };
    }
  }
  return { ok: true };
}

export class VerificationRequiredError extends DomainError {
  constructor(message: string) {
    super(message, "verification_required");
  }
}

export async function assertCan(userId: string, feature: Feature, ctx: AccessContext = {}, exec: Exec = db) {
  const d = await can(userId, feature, ctx, exec);
  if (!d.ok) throw new VerificationRequiredError(d.message);
}

/* ------------------------------------------------------------------ */
/* Guardian consent                                                    */
/* ------------------------------------------------------------------ */

export const GUARDIAN_CONSENT_VERSION = "2026-12";
export const GUARDIAN_CONSENT_TEXT =
  "I am this learner's parent or legal guardian, or I act with their permission. I agree that they may be taught by tutors I book on TutorLink-NG, and that TutorLink-NG may keep their name, age and school details for that purpose. I can withdraw this at any time.";

export async function hasGuardianConsent(learnerId: string, exec: Exec = db): Promise<boolean> {
  const row = await exec.query.guardianConsents.findFirst({ where: and(eq(guardianConsents.learnerId, learnerId), isNull(guardianConsents.withdrawnAt)), columns: { id: true } });
  return !!row;
}

/** A session for a ward needs a guardian's recorded consent. */
export async function assertGuardianConsent(learnerId: string, exec: Exec = db) {
  const l = await exec.query.learners.findFirst({ where: eq(learners.id, learnerId), columns: { kind: true, fullName: true } });
  if (l?.kind !== "ward") return;
  if (!(await hasGuardianConsent(learnerId, exec))) throw new DomainError(`Give your consent for ${l.fullName} first, on the Learners page.`, "guardian_consent");
}

/* ------------------------------------------------------------------ */
/* Daily job                                                           */
/* ------------------------------------------------------------------ */

/** Record lapses (the status already stopped working at the moment it expired) and warn 14 days ahead. */
export async function expireAccess(): Promise<{ expired: number; warned: number }> {
  const now = new Date();
  const lapsed = await db.select().from(verificationProfiles).where(and(eq(verificationProfiles.status, "approved"), lt(verificationProfiles.expiresAt, now))).limit(500);
  for (const p of lapsed) await db.transaction((tx) => syncRole(tx, p.userId, p.role));
  const soon = await db
    .select()
    .from(verificationProfiles)
    .where(and(eq(verificationProfiles.status, "approved"), sql`${verificationProfiles.expiresAt} between now() and now() + interval '14 days'`))
    .limit(500);
  for (const p of soon) {
    await notify({ userId: p.userId, type: "verification.expiring", title: "Your verification ends soon", body: `Verify again before ${p.expiresAt!.toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "long" })} to keep your access.`, href: "/verify", dedupeKey: `access:${p.id}:expiring:${p.expiresAt!.toISOString().slice(0, 10)}` });
  }
  return { expired: lapsed.length, warned: soon.length };
}
