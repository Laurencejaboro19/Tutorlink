import "server-only";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { academicLevelEnum, exams, subjects, tutorAvailability, tutorExams, tutorProfiles, tutorQualifications, tutorServiceAreas, tutorSubjects } from "@/db/schema";
import { audit } from "@/lib/audit";
import { DomainError } from "@/lib/result";
import { assertCan, syncVerification, verificationState } from "./access";
import { discardDocument, documentRefFor, markDocumentDeleted, parseDocumentRef, uploadDocument } from "./documents";
import { recomputeTutorRank } from "./ranking";
import { deleteDocument } from "@/lib/blob";
import type { Tone } from "@/components/ui";

export type TutorProfile = typeof tutorProfiles.$inferSelect;
export type Level = (typeof academicLevelEnum.enumValues)[number];

export const VERIFICATION: Record<TutorProfile["identityStatus"], { label: string; tone: Tone }> = {
  not_submitted: { label: "Not submitted", tone: "neutral" },
  pending: { label: "Pending review", tone: "warning" },
  verified: { label: "Verified", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  needs_info: { label: "More information needed", tone: "warning" },
};

export const IDENTITY_DOCUMENT_TYPES = [
  { value: "nin", label: "National Identification Number (NIN)" },
  { value: "voters_card", label: "Voter's card" },
  { value: "drivers_licence", label: "Driver's licence" },
  { value: "passport", label: "International passport" },
] as const;

export async function getTutorProfile(tutorId: string) {
  const [profile, subjectRows, examRows, quals] = await Promise.all([
    db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutorId) }),
    db.select({ id: subjects.id, name: subjects.name, levels: tutorSubjects.levels }).from(tutorSubjects).innerJoin(subjects, eq(subjects.id, tutorSubjects.subjectId)).where(eq(tutorSubjects.tutorId, tutorId)).orderBy(asc(subjects.name)),
    db.select({ id: tutorExams.examId }).from(tutorExams).where(eq(tutorExams.tutorId, tutorId)),
    db.select().from(tutorQualifications).where(eq(tutorQualifications.tutorId, tutorId)).orderBy(desc(tutorQualifications.createdAt)),
  ]);
  return { profile: profile ?? null, subjects: subjectRows, examIds: examRows.map((e) => e.id), qualifications: quals };
}

/** How a tutor teaches; shown on their profile and used as a search hint. */
export const TEACHING_METHODS = [
  { value: "one_to_one", label: "One-to-one" },
  { value: "small_group", label: "Small groups" },
  { value: "exam_drills", label: "Past questions & exam drills" },
  { value: "project_based", label: "Hands-on projects" },
  { value: "practical_demo", label: "Practical demonstrations" },
  { value: "homework_help", label: "Homework help" },
  { value: "mentoring", label: "Mentoring & coaching" },
  { value: "recorded_material", label: "Notes & recorded material" },
] as const;

export async function updateTutorProfile(
  tutorId: string,
  input: { headline: string | null; bio: string | null; yearsExperience: number; offersPhysical: boolean; offersOnline: boolean; subjectIds: number[]; levels: Level[]; examIds: number[]; teachingMethods?: string[]; skills?: string | null; baseRateNgn?: string | null },
) {
  if (!input.offersPhysical && !input.offersOnline) throw new DomainError("Choose at least one teaching format.");
  await db.transaction(async (tx) => {
    await tx.insert(tutorProfiles).values({ userId: tutorId }).onConflictDoNothing();
    const [before] = await tx.select().from(tutorProfiles).where(eq(tutorProfiles.userId, tutorId)).for("update");
    const validSubjects = input.subjectIds.length ? await tx.select({ id: subjects.id }).from(subjects).where(and(eq(subjects.active, true), inArray(subjects.id, input.subjectIds))) : [];
    const validExams = input.examIds.length ? await tx.select({ id: exams.id }).from(exams).where(and(eq(exams.active, true), inArray(exams.id, input.examIds))) : [];

    // Listing depends on formats: if a tutor drops a format they still need something bookable.
    let isListed = before.isListed;
    if (isListed) {
      const [{ n: areaCount }] = await tx.select({ n: count() }).from(tutorServiceAreas).where(eq(tutorServiceAreas.tutorId, tutorId));
      if (validSubjects.length === 0 || (!input.offersOnline && areaCount === 0)) isListed = false;
    }

    await tx
      .update(tutorProfiles)
      .set({
        headline: input.headline,
        bio: input.bio,
        yearsExperience: input.yearsExperience,
        offersPhysical: input.offersPhysical,
        offersOnline: input.offersOnline,
        isListed,
        ...(input.teachingMethods !== undefined ? { teachingMethods: input.teachingMethods.filter((m) => TEACHING_METHODS.some((t) => t.value === m)) } : {}),
        ...(input.skills !== undefined ? { skills: input.skills } : {}),
        ...(input.baseRateNgn !== undefined ? { baseRateNgn: input.baseRateNgn } : {}),
        updatedAt: new Date(),
      })
      .where(eq(tutorProfiles.userId, tutorId));
    await tx.delete(tutorSubjects).where(eq(tutorSubjects.tutorId, tutorId));
    if (validSubjects.length) await tx.insert(tutorSubjects).values(validSubjects.map((s) => ({ tutorId, subjectId: s.id, levels: input.levels })));
    await tx.delete(tutorExams).where(eq(tutorExams.tutorId, tutorId));
    if (validExams.length) await tx.insert(tutorExams).values(validExams.map((e) => ({ tutorId, examId: e.id })));
    await audit({ actorId: tutorId, actorRole: "tutor", action: "tutor_profile.updated", targetType: "tutor", targetId: tutorId, before: { offersPhysical: before.offersPhysical, offersOnline: before.offersOnline, isListed: before.isListed }, after: { offersPhysical: input.offersPhysical, offersOnline: input.offersOnline, isListed, subjects: validSubjects.length } }, tx);
    await recomputeTutorRank(tutorId, tx);
  });
}

/** Remove a storage object whose row was already soft-deleted. Best effort: the row is the record. */
async function dropStoredObject(removed: { storageKey: string; downloadUrl: string | null } | null) {
  if (removed) await deleteDocument(removed.storageKey, removed.downloadUrl).catch((e) => console.error("blob delete failed", e));
}

/** A file is optional: many tutors present documents in person, which stays allowed. */
export async function addQualification(tutorId: string, input: { title: string; institution: string; yearObtained: number | null; file?: File | null }) {
  const uploaded = input.file ? await uploadDocument({ ownerId: tutorId, kind: "qualification", file: input.file }) : null;
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(tutorQualifications)
        .values({ tutorId, title: input.title, institution: input.institution, yearObtained: input.yearObtained, documentRef: uploaded ? documentRefFor(uploaded.id) : null, status: "pending" })
        .returning();
      // A new entry re-opens qualification review unless it was already verified.
      await tx.update(tutorProfiles).set({ qualificationStatus: "pending", updatedAt: new Date() }).where(and(eq(tutorProfiles.userId, tutorId), inArray(tutorProfiles.qualificationStatus, ["not_submitted", "rejected", "needs_info"])));
      await audit({ actorId: tutorId, actorRole: "tutor", action: "qualification.added", targetType: "tutor", targetId: tutorId, after: { id: row.id, title: input.title, institution: input.institution, documentId: uploaded?.id ?? null } }, tx);
      await syncVerification(tx, tutorId, { actorId: tutorId });
      return row;
    });
  } catch (e) {
    if (uploaded) await discardDocument(uploaded.id).catch(() => {});
    throw e;
  }
}

/** Swap the evidence on a qualification that has not been verified yet. */
export async function replaceQualificationDocument(tutorId: string, qualificationId: string, file: File) {
  const uploaded = await uploadDocument({ ownerId: tutorId, kind: "qualification", file });
  try {
    const { row, superseded } = await db.transaction(async (tx) => {
      // Ownership is re-checked from the database, never taken from the form.
      const [q] = await tx.select().from(tutorQualifications).where(and(eq(tutorQualifications.id, qualificationId), eq(tutorQualifications.tutorId, tutorId))).for("update");
      if (!q) throw new DomainError("Qualification not found.");
      if (q.status === "verified") throw new DomainError("This qualification is already verified. Add a new entry instead of replacing the file.");
      if (q.status !== "pending" && q.status !== "needs_info") throw new DomainError("You cannot replace the file on this qualification.");
      const old = parseDocumentRef(q.documentRef);
      await tx.update(tutorQualifications).set({ documentRef: documentRefFor(uploaded.id), status: "pending", reviewNote: null }).where(eq(tutorQualifications.id, q.id));
      await tx.update(tutorProfiles).set({ qualificationStatus: "pending", updatedAt: new Date() }).where(and(eq(tutorProfiles.userId, tutorId), inArray(tutorProfiles.qualificationStatus, ["not_submitted", "rejected", "needs_info"])));
      const superseded = old?.kind === "document" && old.documentId !== uploaded.id ? await markDocumentDeleted(old.documentId, tx) : null;
      await audit({ actorId: tutorId, actorRole: "tutor", action: "qualification.document_replaced", targetType: "tutor", targetId: tutorId, before: { id: q.id, documentRef: q.documentRef, status: q.status }, after: { id: q.id, documentId: uploaded.id } }, tx);
      await syncVerification(tx, tutorId, { actorId: tutorId });
      return { row: q, superseded };
    });
    await dropStoredObject(superseded);
    return row;
  } catch (e) {
    await discardDocument(uploaded.id).catch(() => {});
    throw e;
  }
}

export async function removeQualification(tutorId: string, id: string) {
  const { row, superseded } = await db.transaction(async (tx) => {
    const [row] = await tx.delete(tutorQualifications).where(and(eq(tutorQualifications.id, id), eq(tutorQualifications.tutorId, tutorId))).returning();
    if (!row) throw new DomainError("Qualification not found.");
    const [{ n }] = await tx.select({ n: count() }).from(tutorQualifications).where(eq(tutorQualifications.tutorId, tutorId));
    if (n === 0) await tx.update(tutorProfiles).set({ qualificationStatus: "not_submitted", updatedAt: new Date() }).where(eq(tutorProfiles.userId, tutorId));
    const attached = parseDocumentRef(row.documentRef);
    const superseded = attached?.kind === "document" ? await markDocumentDeleted(attached.documentId, tx) : null;
    await audit({ actorId: tutorId, actorRole: "tutor", action: "qualification.removed", targetType: "tutor", targetId: tutorId, before: { id: row.id, title: row.title, status: row.status } }, tx);
    await syncVerification(tx, tutorId, { actorId: tutorId });
    await recomputeTutorRank(tutorId, tx);
    return { row, superseded };
  });
  await dropStoredObject(superseded);
  return row;
}

function assertIdentitySubmittable(status: TutorProfile["identityStatus"]) {
  if (status === "verified") throw new DomainError("Your identity is already verified.");
  if (status === "pending") throw new DomainError("Your submission is already under review.");
}

/**
 * Tutor submits identity evidence for admin review. Status always goes to "pending" —
 * never "verified". A file is optional (some tutors present the document in person); when
 * one is given, `identityDocumentRef` holds `doc:<uuid>` and the superseded upload is
 * soft-deleted. Without a file the typed document number is stored as before.
 */
export async function submitIdentity(tutorId: string, input: { documentType: string; documentNumber: string; file?: File | null }) {
  // Check the state before spending an upload slot on a submission that cannot be accepted.
  const existing = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutorId) });
  if (!existing) throw new DomainError("Tutor profile not found.");
  assertIdentitySubmittable(existing.identityStatus);

  const uploaded = input.file ? await uploadDocument({ ownerId: tutorId, kind: "identity", file: input.file }) : null;
  try {
    const superseded = await db.transaction(async (tx) => {
      const [p] = await tx.select().from(tutorProfiles).where(eq(tutorProfiles.userId, tutorId)).for("update");
      if (!p) throw new DomainError("Tutor profile not found.");
      assertIdentitySubmittable(p.identityStatus);
      const old = parseDocumentRef(p.identityDocumentRef);
      await tx
        .update(tutorProfiles)
        .set({
          identityStatus: "pending",
          identityDocumentType: input.documentType,
          identityDocumentRef: uploaded ? documentRefFor(uploaded.id) : input.documentNumber,
          identityReviewNote: null,
          updatedAt: new Date(),
        })
        .where(eq(tutorProfiles.userId, tutorId));
      const superseded = uploaded && old?.kind === "document" && old.documentId !== uploaded.id ? await markDocumentDeleted(old.documentId, tx) : null;
      await audit(
        {
          actorId: tutorId,
          actorRole: "tutor",
          action: "identity.submitted",
          targetType: "tutor",
          targetId: tutorId,
          before: { identityStatus: p.identityStatus },
          after: { documentType: input.documentType, documentId: uploaded?.id ?? null, supersededDocumentId: superseded?.id ?? null },
        },
        tx,
      );
      await syncVerification(tx, tutorId, { actorId: tutorId });
      return superseded;
    });
    await dropStoredObject(superseded);
  } catch (e) {
    if (uploaded) await discardDocument(uploaded.id).catch(() => {});
    throw e;
  }
}

export type ListingRequirement = { key: string; label: string; met: boolean; href: string; hint: string };

export async function listingRequirements(tutorId: string): Promise<{ requirements: ListingRequirement[]; allMet: boolean; profile: TutorProfile | null }> {
  const profile = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutorId) });
  if (!profile) return { requirements: [], allMet: false, profile: null };
  const [[{ n: subjectCount }], [{ n: windowCount }], [{ n: areaCount }]] = await Promise.all([
    db.select({ n: count() }).from(tutorSubjects).where(eq(tutorSubjects.tutorId, tutorId)),
    db.select({ n: count() }).from(tutorAvailability).where(eq(tutorAvailability.tutorId, tutorId)),
    db.select({ n: count() }).from(tutorServiceAreas).where(eq(tutorServiceAreas.tutorId, tutorId)),
  ]);
  const [verified] = await verificationState({ id: tutorId, isTutor: true, isStudent: false, isGuardian: false });
  const requirements: ListingRequirement[] = [
    { key: "verification", label: "Tutor verification approved", met: verified?.approved ?? false, href: "/verify", hint: verified?.reason ?? "Complete your verification steps." },
    { key: "subjects", label: "At least one subject", met: subjectCount > 0, href: "/tutor/profile#profile", hint: "Pick the subjects you teach." },
    { key: "availability", label: "At least one availability window", met: windowCount > 0, href: "/tutor/availability", hint: "Students can only book inside your windows." },
    { key: "reach", label: "Online sessions enabled or at least one service area", met: profile.offersOnline || areaCount > 0, href: profile.offersPhysical ? "/tutor/availability" : "/tutor/profile#profile", hint: "Enable online teaching, or add an in-person service area." },
  ];
  return { requirements, allMet: requirements.every((r) => r.met), profile };
}

export async function setListed(tutorId: string, listed: boolean) {
  const { allMet, requirements, profile } = await listingRequirements(tutorId);
  if (!profile) throw new DomainError("Tutor profile not found.");
  if (listed && !allMet) {
    const missing = requirements.filter((r) => !r.met).map((r) => r.label.toLowerCase());
    throw new DomainError(`You cannot list your profile yet. Still needed: ${missing.join("; ")}.`);
  }
  if (listed) await assertCan(tutorId, "package.publish");
  await db.transaction(async (tx) => {
    await tx.update(tutorProfiles).set({ isListed: listed, updatedAt: new Date() }).where(eq(tutorProfiles.userId, tutorId));
    await audit({ actorId: tutorId, actorRole: "tutor", action: listed ? "tutor.listed" : "tutor.unlisted", targetType: "tutor", targetId: tutorId }, tx);
    await recomputeTutorRank(tutorId, tx);
  });
}
