import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { educationLevels, guardianConsents, learnerGuardians, learners, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { APP_NAME } from "@/lib/brand";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { GUARDIAN_CONSENT_VERSION, isIdentityChecked, syncVerification } from "@/server/access";

/**
 * Learner profiles and guardianship.
 *
 * - An adult student keeps one `kind=self` learner row: their academic profile.
 * - A guardian manages `kind=ward` rows. A ward has no login, so a child is never messaged
 *   directly and never asked for a selfie or an identity document; everything goes through
 *   the guardians linked in `learner_guardians`.
 * - A ward can have several guardians. Only accepted links count; a pending invite gives
 *   the invitee nothing until they accept it.
 * - Nothing here deletes a learner: a guardian asks for closure and an admin acts on it.
 */

export const RELATIONSHIPS = ["parent", "legal_guardian", "relative", "other"] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];
export const RELATIONSHIP_LABELS: Record<Relationship, string> = { parent: "Parent", legal_guardian: "Legal guardian", relative: "Relative", other: "Other carer" };

export const MAX_WARDS = 12;
export const ADULT_AGE = 18;

export type LearnerInput = {
  fullName: string;
  dateOfBirth?: string | null;
  educationLevelId?: number | null;
  schoolName?: string | null;
  institution?: string | null;
  faculty?: string | null;
  department?: string | null;
  courseOfStudy?: string | null;
  interests?: string | null;
  goals?: string | null;
  preferredSubjectIds?: number[];
};

/** Whole years between a YYYY-MM-DD birth date and `at`. */
export function ageOn(dateOfBirth: string, at = new Date()): number {
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  let age = at.getUTCFullYear() - y;
  const beforeBirthday = at.getUTCMonth() + 1 < m || (at.getUTCMonth() + 1 === m && at.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

function validDob(dob: string | null | undefined): string | null {
  if (!dob) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new DomainError("Enter the date of birth as a full date.");
  const t = Date.parse(`${dob}T00:00:00Z`);
  if (Number.isNaN(t) || t > Date.now()) throw new DomainError("That date of birth is not valid.");
  if (ageOn(dob) > 110) throw new DomainError("That date of birth is not valid.");
  return dob;
}

function clean(input: LearnerInput) {
  return {
    fullName: input.fullName.trim(),
    dateOfBirth: validDob(input.dateOfBirth),
    educationLevelId: input.educationLevelId ?? null,
    schoolName: input.schoolName?.trim() || null,
    institution: input.institution?.trim() || null,
    faculty: input.faculty?.trim() || null,
    department: input.department?.trim() || null,
    courseOfStudy: input.courseOfStudy?.trim() || null,
    interests: input.interests?.trim() || null,
    goals: input.goals?.trim() || null,
    preferredSubjectIds: Array.from(new Set(input.preferredSubjectIds ?? [])).slice(0, 20),
  };
}

/* ------------------------------------------------------------------ */
/* Adult student's own academic profile                               */
/* ------------------------------------------------------------------ */

export async function getSelfLearner(userId: string) {
  return (await db.query.learners.findFirst({ where: and(eq(learners.userId, userId), eq(learners.kind, "self")) })) ?? null;
}

export async function saveSelfLearner(userId: string, input: LearnerInput) {
  const v = clean(input);
  if (v.dateOfBirth && ageOn(v.dateOfBirth) < ADULT_AGE) {
    throw new DomainError("Learners under 18 are registered by a parent or guardian. Ask them to add you from their account.", "minor_self_registration");
  }
  return db.transaction(async (tx) => {
    const existing = await tx.query.learners.findFirst({ where: and(eq(learners.userId, userId), eq(learners.kind, "self")) });
    if (existing) {
      if (v.dateOfBirth !== existing.dateOfBirth && (await isIdentityChecked(userId, tx))) throw new DomainError("Your date of birth has been checked. Ask for a change on your Profile page.", "identity_locked");
      await tx.update(learners).set({ ...v, updatedAt: new Date() }).where(eq(learners.id, existing.id));
      await audit({ actorId: userId, action: "learner.self_updated", targetType: "learner", targetId: existing.id }, tx);
      return existing.id;
    }
    const [row] = await tx.insert(learners).values({ ...v, kind: "self", userId, createdBy: userId }).returning({ id: learners.id });
    await audit({ actorId: userId, action: "learner.self_created", targetType: "learner", targetId: row.id }, tx);
    return row.id;
  });
}

/** The date of birth alone, kept on the same record as the rest of an adult's own learning profile. */
export async function saveSelfDateOfBirth(tx: Tx, userId: string, fullName: string, dateOfBirth: string | null) {
  const dob = validDob(dateOfBirth);
  if (dob && ageOn(dob) < ADULT_AGE) throw new DomainError("An account of your own is for people aged 18 and over. A parent or guardian can add you from their account.", "minor_self_registration");
  const [row] = await tx.select({ id: learners.id }).from(learners).where(and(eq(learners.userId, userId), eq(learners.kind, "self"))).for("update");
  if (row) await tx.update(learners).set({ dateOfBirth: dob, updatedAt: new Date() }).where(eq(learners.id, row.id));
  else if (dob) await tx.insert(learners).values({ fullName, dateOfBirth: dob, kind: "self", userId, createdBy: userId });
}

/* ------------------------------------------------------------------ */
/* Wards                                                              */
/* ------------------------------------------------------------------ */

/** Throws unless `guardianId` has an accepted link to `learnerId`. Returns the link. */
export async function assertGuardianOf(guardianId: string, learnerId: string, exec: Tx | typeof db = db) {
  const [link] = await exec
    .select()
    .from(learnerGuardians)
    .where(and(eq(learnerGuardians.learnerId, learnerId), eq(learnerGuardians.guardianId, guardianId), sql`${learnerGuardians.acceptedAt} is not null`))
    .limit(1);
  if (!link) throw new DomainError("You are not a guardian of that learner.", "forbidden");
  return link;
}

export async function listWards(guardianId: string) {
  const rows = await db
    .select({
      id: learners.id,
      fullName: learners.fullName,
      dateOfBirth: learners.dateOfBirth,
      schoolName: learners.schoolName,
      levelLabel: educationLevels.name,
      educationLevelId: learners.educationLevelId,
      interests: learners.interests,
      goals: learners.goals,
      preferredSubjectIds: learners.preferredSubjectIds,
      allowTutorContact: learners.allowTutorContact,
      ageEvidence: learners.ageEvidence,
      status: learners.status,
      relationship: learnerGuardians.relationship,
      isPrimary: learnerGuardians.isPrimary,
      authority: learnerGuardians.authority,
      evidenceDocId: learnerGuardians.evidenceDocId,
      consented: sql<boolean>`exists (select 1 from guardian_consents gc where gc.learner_id = ${learners.id} and gc.withdrawn_at is null)`,
      consentedByMe: sql<boolean>`exists (select 1 from guardian_consents gc where gc.learner_id = ${learners.id} and gc.guardian_id = ${guardianId} and gc.withdrawn_at is null)`,
    })
    .from(learnerGuardians)
    .innerJoin(learners, eq(learners.id, learnerGuardians.learnerId))
    .leftJoin(educationLevels, eq(educationLevels.id, learners.educationLevelId))
    .where(and(eq(learnerGuardians.guardianId, guardianId), sql`${learnerGuardians.acceptedAt} is not null`, eq(learners.kind, "ward"), sql`${learners.status} <> 'closed'`))
    .orderBy(asc(learners.fullName));
  if (!rows.length) return [];
  const co = await db
    .select({ learnerId: learnerGuardians.learnerId, guardianId: learnerGuardians.guardianId, name: users.fullName, relationship: learnerGuardians.relationship, accepted: sql<boolean>`${learnerGuardians.acceptedAt} is not null` })
    .from(learnerGuardians)
    .innerJoin(users, eq(users.id, learnerGuardians.guardianId))
    .where(inArray(learnerGuardians.learnerId, rows.map((r) => r.id)));
  return rows.map((r) => ({ ...r, age: r.dateOfBirth ? ageOn(r.dateOfBirth) : null, guardians: co.filter((c) => c.learnerId === r.id && c.guardianId !== guardianId) }));
}

export async function addWard(guardianId: string, input: LearnerInput & { relationship: Relationship; consent?: boolean }) {
  const v = clean(input);
  if (!(await rateLimit(`ward:add:${guardianId}`, 20, 86_400))) throw new DomainError("You have added a lot of learners today. Try again tomorrow.", "rate_limited");
  return db.transaction(async (tx) => {
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(learnerGuardians)
      .innerJoin(learners, eq(learners.id, learnerGuardians.learnerId))
      .where(and(eq(learnerGuardians.guardianId, guardianId), sql`${learners.status} <> 'closed'`));
    if (n >= MAX_WARDS) throw new DomainError(`You can manage up to ${MAX_WARDS} learners. Contact support if you need more.`);
    const [row] = await tx.insert(learners).values({ ...v, kind: "ward", createdBy: guardianId }).returning({ id: learners.id });
    await tx.insert(learnerGuardians).values({ learnerId: row.id, guardianId, relationship: input.relationship, isPrimary: true, acceptedAt: new Date() });
    await tx.update(users).set({ isGuardian: true, isStudent: true, updatedAt: new Date() }).where(eq(users.id, guardianId));
    if (input.consent) await tx.insert(guardianConsents).values({ learnerId: row.id, guardianId, version: GUARDIAN_CONSENT_VERSION });
    await syncVerification(tx, guardianId, { actorId: guardianId });
    await audit({ actorId: guardianId, action: "learner.ward_added", targetType: "learner", targetId: row.id, after: { relationship: input.relationship, minor: v.dateOfBirth ? ageOn(v.dateOfBirth) < ADULT_AGE : null } }, tx);
    return row.id;
  });
}

export async function updateWard(guardianId: string, learnerId: string, input: LearnerInput & { allowTutorContact?: boolean }) {
  const v = clean(input);
  return db.transaction(async (tx) => {
    await assertGuardianOf(guardianId, learnerId, tx);
    const [before] = await tx.select().from(learners).where(eq(learners.id, learnerId)).for("update");
    if (!before || before.kind !== "ward" || before.status === "closed") throw new DomainError("That learner profile is closed.");
    await tx
      .update(learners)
      .set({ ...v, allowTutorContact: input.allowTutorContact ?? before.allowTutorContact, updatedAt: new Date() })
      .where(eq(learners.id, learnerId));
    await audit({ actorId: guardianId, action: "learner.ward_updated", targetType: "learner", targetId: learnerId, before: { fullName: before.fullName, dateOfBirth: before.dateOfBirth }, after: { fullName: v.fullName, dateOfBirth: v.dateOfBirth } }, tx);
  });
}

/**
 * Give or withdraw consent for a ward to be taught. Withdrawing stops new bookings for them;
 * sessions already booked stay until the guardian cancels them in the usual way.
 */
export async function setGuardianConsent(guardianId: string, learnerId: string, granted: boolean) {
  await db.transaction(async (tx) => {
    await assertGuardianOf(guardianId, learnerId, tx);
    if (granted) await tx.insert(guardianConsents).values({ learnerId, guardianId, version: GUARDIAN_CONSENT_VERSION }).onConflictDoNothing();
    else await tx.update(guardianConsents).set({ withdrawnAt: new Date() }).where(and(eq(guardianConsents.learnerId, learnerId), eq(guardianConsents.guardianId, guardianId), isNull(guardianConsents.withdrawnAt)));
    await audit({ actorId: guardianId, action: granted ? "learner.consent_given" : "learner.consent_withdrawn", targetType: "learner", targetId: learnerId, after: { version: GUARDIAN_CONSENT_VERSION } }, tx);
  });
}

/** Ask an admin to close a ward's profile. The data stays until an admin acts. */
export async function requestWardClosure(guardianId: string, learnerId: string, reason: string) {
  await db.transaction(async (tx) => {
    await assertGuardianOf(guardianId, learnerId, tx);
    await tx.update(learners).set({ status: "closure_requested", updatedAt: new Date() }).where(and(eq(learners.id, learnerId), eq(learners.status, "active")));
    await audit({ actorId: guardianId, action: "learner.closure_requested", targetType: "learner", targetId: learnerId, after: { reason: reason.slice(0, 500) } }, tx);
  });
}

export async function cancelWardClosure(guardianId: string, learnerId: string) {
  await db.transaction(async (tx) => {
    await assertGuardianOf(guardianId, learnerId, tx);
    await tx.update(learners).set({ status: "active", updatedAt: new Date() }).where(and(eq(learners.id, learnerId), eq(learners.status, "closure_requested")));
    await audit({ actorId: guardianId, action: "learner.closure_cancelled", targetType: "learner", targetId: learnerId }, tx);
  });
}

/* ------------------------------------------------------------------ */
/* Co-guardian invitations                                            */
/* ------------------------------------------------------------------ */

/**
 * Invite another account holder to share a ward. The invitee must already have an
 * account (we never create accounts for people), and gets nothing until they accept.
 */
export async function inviteCoGuardian(guardianId: string, learnerId: string, email: string, relationship: Relationship) {
  if (!(await rateLimit(`ward:invite:${guardianId}`, 10, 86_400))) throw new DomainError("You have sent a lot of invitations today. Try again tomorrow.", "rate_limited");
  return db.transaction(async (tx) => {
    const link = await assertGuardianOf(guardianId, learnerId, tx);
    if (!link.isPrimary) throw new DomainError("Only the primary guardian can invite another guardian.", "forbidden");
    const invitee = await tx.query.users.findFirst({ where: and(eq(users.email, email.toLowerCase()), isNull(users.deletedAt)) });
    // Same answer whether or not the address exists, so this cannot be used to probe for accounts.
    const generic = `If that address belongs to a ${APP_NAME} account, they will see your invitation when they sign in.`;
    if (!invitee || invitee.status !== "active") {
      await audit({ actorId: guardianId, action: "learner.guardian_invite_unmatched", targetType: "learner", targetId: learnerId }, tx);
      return generic;
    }
    if (invitee.id === guardianId) throw new DomainError("You are already a guardian of this learner.");
    const ward = await tx.query.learners.findFirst({ where: eq(learners.id, learnerId) });
    await tx.insert(learnerGuardians).values({ learnerId, guardianId: invitee.id, relationship, invitedBy: guardianId }).onConflictDoNothing();
    await notify(
      { userId: invitee.id, type: "guardian.invited", title: "Guardian invitation", body: `You have been invited to help manage ${ward?.fullName ?? "a learner"}'s learning. Review it under Learners.`, href: "/dashboard/learners", dedupeKey: `guardian-invite:${learnerId}:${invitee.id}` },
      tx,
    );
    await audit({ actorId: guardianId, action: "learner.guardian_invited", targetType: "learner", targetId: learnerId, after: { inviteeId: invitee.id, relationship } }, tx);
    return generic;
  });
}

export async function pendingGuardianInvites(userId: string) {
  return db
    .select({ learnerId: learners.id, learnerName: learners.fullName, relationship: learnerGuardians.relationship, invitedByName: sql<string | null>`(select full_name from users u where u.id = ${learnerGuardians.invitedBy})` })
    .from(learnerGuardians)
    .innerJoin(learners, eq(learners.id, learnerGuardians.learnerId))
    .where(and(eq(learnerGuardians.guardianId, userId), isNull(learnerGuardians.acceptedAt), sql`${learners.status} <> 'closed'`));
}

export async function respondToGuardianInvite(userId: string, learnerId: string, accept: boolean) {
  await db.transaction(async (tx) => {
    const [link] = await tx
      .select()
      .from(learnerGuardians)
      .where(and(eq(learnerGuardians.learnerId, learnerId), eq(learnerGuardians.guardianId, userId), isNull(learnerGuardians.acceptedAt)))
      .for("update");
    if (!link) throw new DomainError("That invitation is no longer open.");
    if (accept) {
      await tx.update(learnerGuardians).set({ acceptedAt: new Date() }).where(and(eq(learnerGuardians.learnerId, learnerId), eq(learnerGuardians.guardianId, userId)));
      await tx.update(users).set({ isGuardian: true, isStudent: true, updatedAt: new Date() }).where(eq(users.id, userId));
      await syncVerification(tx, userId, { actorId: userId });
    } else {
      await tx.delete(learnerGuardians).where(and(eq(learnerGuardians.learnerId, learnerId), eq(learnerGuardians.guardianId, userId)));
    }
    if (link.invitedBy) {
      await notify({ userId: link.invitedBy, type: "guardian.invite_answered", title: accept ? "Guardian invitation accepted" : "Guardian invitation declined", body: accept ? "Another guardian now shares this learner's profile with you." : "Your guardian invitation was declined.", href: "/dashboard/learners" }, tx);
    }
    await audit({ actorId: userId, action: accept ? "learner.guardian_accepted" : "learner.guardian_declined", targetType: "learner", targetId: learnerId }, tx);
  });
}

/** A primary guardian removes a co-guardian, or any guardian leaves (never the last one). */
export async function removeGuardianLink(actorId: string, learnerId: string, guardianId: string) {
  await db.transaction(async (tx) => {
    const mine = await assertGuardianOf(actorId, learnerId, tx);
    if (guardianId !== actorId && !mine.isPrimary) throw new DomainError("Only the primary guardian can remove another guardian.", "forbidden");
    const all = await tx.select().from(learnerGuardians).where(eq(learnerGuardians.learnerId, learnerId)).for("update");
    const accepted = all.filter((l) => l.acceptedAt);
    const target = all.find((l) => l.guardianId === guardianId);
    if (!target) throw new DomainError("That person is not linked to this learner.");
    if (target.acceptedAt && accepted.length <= 1) throw new DomainError("A learner must keep at least one guardian. Ask for the profile to be closed instead.");
    await tx.delete(learnerGuardians).where(and(eq(learnerGuardians.learnerId, learnerId), eq(learnerGuardians.guardianId, guardianId)));
    if (target.isPrimary) {
      const next = accepted.find((l) => l.guardianId !== guardianId);
      if (next) await tx.update(learnerGuardians).set({ isPrimary: true }).where(and(eq(learnerGuardians.learnerId, learnerId), eq(learnerGuardians.guardianId, next.guardianId)));
    }
    await audit({ actorId, action: "learner.guardian_removed", targetType: "learner", targetId: learnerId, after: { guardianId } }, tx);
  });
}

/** Learners a booking can be made for: the user themself (null) and their wards. */
export async function bookableLearners(userId: string) {
  const wards = await listWards(userId);
  return wards.filter((w) => w.status === "active").map((w) => ({ id: w.id, name: w.fullName }));
}

/* ------------------------------------------------------------------ */
/* Admin                                                              */
/* ------------------------------------------------------------------ */

export async function closureRequests() {
  return db
    .select({ id: learners.id, fullName: learners.fullName, createdBy: learners.createdBy, guardianName: users.fullName, guardianEmail: users.email, updatedAt: learners.updatedAt })
    .from(learners)
    .innerJoin(users, eq(users.id, learners.createdBy))
    .where(eq(learners.status, "closure_requested"))
    .orderBy(asc(learners.updatedAt))
    .limit(100);
}

/** Close a ward profile after a guardian asked. Bookings and payments stay on record. */
export async function adminCloseLearner(actor: { id: string; adminRole?: string | null }, learnerId: string, note: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(learners).where(eq(learners.id, learnerId)).for("update");
    if (!row || row.status !== "closure_requested") throw new DomainError("That profile has no open closure request.");
    await tx.update(learners).set({ status: "closed", allowTutorContact: false, updatedAt: new Date() }).where(eq(learners.id, learnerId));
    const guardians = await tx.select({ id: learnerGuardians.guardianId }).from(learnerGuardians).where(eq(learnerGuardians.learnerId, learnerId));
    for (const g of guardians) {
      await notify({ userId: g.id, type: "guardian.learner_closed", title: "Learner profile closed", body: `${row.fullName}'s profile has been closed as you asked.`, href: "/dashboard/learners" }, tx);
    }
    await audit({ actorId: actor.id, actorRole: actor.adminRole ?? null, action: "learner.closed", targetType: "learner", targetId: learnerId, after: { note: note.slice(0, 500) } }, tx);
  });
}
