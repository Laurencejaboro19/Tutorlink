import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { learnerGuardians, learners, tutorProfiles, users, verificationRequests } from "@/db/schema";
import { audit } from "@/lib/audit";
import { safeEqual } from "@/lib/auth";
import { deleteDocument } from "@/lib/blob";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { requirePermission, type AdminActor } from "@/server/admin";
import { discardDocument, markDocumentDeleted, uploadDocument } from "@/server/documents";
import { activeIdentityProvider } from "@/server/identity-provider";
import { ADULT_AGE, ageOn, assertGuardianOf } from "@/server/learners";

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

export const VERIFICATION_STATUSES = ["not_started", "pending", "processing", "under_review", "needs_info", "verified", "rejected", "expired", "suspended"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export const STATUS_LABELS: Record<VerificationStatus, string> = {
  not_started: "Not started",
  pending: "Pending",
  processing: "Processing",
  under_review: "Under review",
  needs_info: "Additional information required",
  verified: "Verified",
  rejected: "Rejected",
  expired: "Expired",
  suspended: "Suspended",
};

export const CHALLENGE_STEPS = {
  turn_left: "Turn your head slowly to your left",
  turn_right: "Turn your head slowly to your right",
  look_up: "Tilt your chin up a little",
  look_down: "Tilt your chin down a little",
  blink: "Blink twice",
  smile: "Smile",
} as const;
export type ChallengeStep = keyof typeof CHALLENGE_STEPS | "look_straight";
export const STEP_LABELS: Record<ChallengeStep, string> = { look_straight: "Look straight at the camera", ...CHALLENGE_STEPS };

export const ID_DOCUMENT_TYPES = {
  nin: "National Identity Number (NIN) slip or card",
  passport: "International passport",
  drivers_licence: "Driver's licence",
  voters_card: "Permanent voter's card",
} as const;
export type IdDocumentType = keyof typeof ID_DOCUMENT_TYPES;

const CHALLENGE_TTL_MS = 15 * 60_000;
const VERIFIED_FOR_MS = 2 * 365 * 86_400_000;
export const FRAME_RETENTION_DAYS = 30;

export function normaliseDocumentNumber(type: IdDocumentType, raw: string): string {
  const v = raw.replace(/[\s-]/g, "").toUpperCase();
  const ok =
    type === "nin" ? /^\d{11}$/.test(v) : type === "passport" ? /^[A-Z]\d{8}$/.test(v) : type === "drivers_licence" ? /^[A-Z0-9]{8,15}$/.test(v) : /^[A-Z0-9]{9,20}$/.test(v);
  if (!ok) {
    const hint = type === "nin" ? "A NIN is 11 digits." : type === "passport" ? "A Nigerian passport number is one letter and 8 digits, e.g. A12345678." : "Use only the letters and numbers printed on the card.";
    throw new DomainError(`That document number does not look right. ${hint}`, "document_number");
  }
  return v;
}

/** A random movement sequence: always starts looking straight, then 3 distinct moves. */
export function issueChallengeSteps(): ChallengeStep[] {
  const pool = Object.keys(CHALLENGE_STEPS) as (keyof typeof CHALLENGE_STEPS)[];
  const picked: ChallengeStep[] = [];
  while (picked.length < 3) {
    const s = pool[randomInt(pool.length)];
    if (!picked.includes(s)) picked.push(s);
  }
  return ["look_straight", ...picked];
}

/* ------------------------------------------------------------------ */
/* User side                                                           */
/* ------------------------------------------------------------------ */

type RoleContext = "tutor" | "student" | "guardian";

/** The user's identity verification state, with expiry applied on read. */
export async function identityStatusFor(userId: string) {
  const [row] = await db
    .select()
    .from(verificationRequests)
    .where(and(eq(verificationRequests.userId, userId), eq(verificationRequests.kind, "identity"), isNotNull(verificationRequests.submittedAt)))
    .orderBy(desc(verificationRequests.submittedAt))
    .limit(1);
  if (!row) return { status: "not_started" as VerificationStatus, request: null };
  const status: VerificationStatus = row.status === "verified" && row.expiresAt && row.expiresAt < new Date() ? "expired" : row.status;
  return { status, request: row };
}

export async function startIdentityCheck(user: { id: string; isTutor: boolean; isGuardian: boolean }, roleContext: RoleContext) {
  if (roleContext === "tutor" && !user.isTutor) throw new DomainError("Only tutors can verify as a tutor.");
  if (roleContext === "guardian" && !user.isGuardian) throw new DomainError("Add a learner first to verify as a guardian.");
  const self = await db.query.learners.findFirst({ where: and(eq(learners.userId, user.id), eq(learners.kind, "self")) });
  if (self?.dateOfBirth) {
    if (ageOn(self.dateOfBirth) < ADULT_AGE) throw new DomainError("Identity checks are for adults. A parent or guardian manages verification for learners under 18.", "minor");
  }
  const current = await identityStatusFor(user.id);
  if (current.status === "verified") throw new DomainError("Your identity is already verified.");
  if (current.status === "under_review" || current.status === "processing") throw new DomainError("Your last submission is still being reviewed.");
  if (current.status === "suspended") throw new DomainError("Your verification is suspended. Contact support.");
  if (!(await rateLimit(`idv:start:${user.id}`, 8, 86_400))) throw new DomainError("You have started a lot of checks today. Try again tomorrow.", "rate_limited");

  const nonce = randomBytes(24).toString("base64url");
  const steps = issueChallengeSteps();
  const now = new Date();
  return db.transaction(async (tx) => {
    const [draft] = await tx
      .select({ id: verificationRequests.id })
      .from(verificationRequests)
      .where(and(eq(verificationRequests.userId, user.id), eq(verificationRequests.kind, "identity"), isNull(verificationRequests.submittedAt)))
      .limit(1);
    let id = draft?.id;
    if (id) {
      await tx.update(verificationRequests).set({ roleContext, challengeNonce: nonce, challengeSteps: steps, challengeIssuedAt: now, updatedAt: now }).where(eq(verificationRequests.id, id));
    } else {
      const [row] = await tx
        .insert(verificationRequests)
        .values({ userId: user.id, kind: "identity", roleContext, status: "pending", challengeNonce: nonce, challengeSteps: steps, challengeIssuedAt: now })
        .returning({ id: verificationRequests.id });
      id = row.id;
    }
    await audit({ actorId: user.id, action: "verification.started", targetType: "verification", targetId: id, after: { roleContext } }, tx);
    return { id, nonce, steps };
  });
}

export type CaptureCheck = { step: string; brightness: number; sharpness: number; faceInOval: boolean | null };

export function parseCaptureChecks(raw: string | null | undefined, expected: number): CaptureCheck[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, expected).map((c) => ({
      step: String(c?.step ?? "").slice(0, 20),
      brightness: Math.max(0, Math.min(255, Number(c?.brightness) || 0)),
      sharpness: Math.max(0, Math.min(1000, Number(c?.sharpness) || 0)),
      faceInOval: typeof c?.faceInOval === "boolean" ? c.faceInOval : null,
    }));
  } catch {
    return [];
  }
}

export async function submitIdentityCheck(
  userId: string,
  input: { requestId: string; nonce: string; documentType: IdDocumentType; documentNumber: string; documentFile: File; frames: File[]; captureChecks?: string | null },
) {
  const number = normaliseDocumentNumber(input.documentType, input.documentNumber);
  const req = await db.query.verificationRequests.findFirst({ where: and(eq(verificationRequests.id, input.requestId), eq(verificationRequests.userId, userId)) });
  if (!req || req.kind !== "identity" || req.submittedAt) throw new DomainError("That check has expired. Start again.", "stale");
  if (!req.challengeNonce || !safeEqual(req.challengeNonce, input.nonce)) throw new DomainError("That check has expired. Start again.", "stale");
  if (!req.challengeIssuedAt || Date.now() - req.challengeIssuedAt.getTime() > CHALLENGE_TTL_MS) throw new DomainError("That check took too long. Start again for a new set of movements.", "stale");
  const steps = req.challengeSteps ?? [];
  if (input.frames.length !== steps.length) throw new DomainError("Some camera frames are missing. Start the camera step again.");
  const checks = parseCaptureChecks(input.captureChecks, steps.length);

  const uploaded: string[] = [];
  try {
    const doc = await uploadDocument({ ownerId: userId, kind: "verification_document", file: input.documentFile });
    uploaded.push(doc.id);
    const frameIds: string[] = [];
    for (const f of input.frames) {
      const m = await uploadDocument({ ownerId: userId, kind: "verification_frame", file: f });
      uploaded.push(m.id);
      frameIds.push(m.id);
    }
    const provider = activeIdentityProvider();
    const outcome = await provider.submit({ requestId: req.id, userId, documentType: input.documentType, documentNumber: number, steps });
    await db.transaction(async (tx) => {
      const now = new Date();
      const [locked] = await tx.select().from(verificationRequests).where(eq(verificationRequests.id, req.id)).for("update");
      if (!locked || locked.submittedAt) throw new DomainError("That check was already submitted.");
      await tx
        .update(verificationRequests)
        .set({
          status: outcome.status,
          documentType: input.documentType,
          documentNumberEnc: encryptSecret(number),
          documentNumberLast4: number.slice(-4),
          documentDocId: doc.id,
          frameDocIds: frameIds,
          captureChecks: checks,
          challengeNonce: null,
          provider: provider.name,
          providerRef: outcome.providerRef ?? null,
          providerResult: outcome.result ?? null,
          reviewNote: null,
          submittedAt: now,
          updatedAt: now,
        })
        .where(eq(verificationRequests.id, req.id));
      if (req.roleContext === "tutor") {
        await tx
          .update(tutorProfiles)
          .set({ identityStatus: "pending", identityDocumentType: input.documentType, identityReviewNote: null, updatedAt: now })
          .where(and(eq(tutorProfiles.userId, userId), sql`${tutorProfiles.identityStatus} <> 'verified'`));
      }
      await audit({ actorId: userId, action: "verification.submitted", targetType: "verification", targetId: req.id, after: { documentType: input.documentType, frames: frameIds.length, provider: provider.name } }, tx);
    });
  } catch (e) {
    for (const id of uploaded) await discardDocument(id).catch(() => {});
    throw e;
  }
}

/** Guardian uploads proof that they may act for a ward (birth certificate, court order...). */
export async function submitGuardianshipEvidence(guardianId: string, learnerId: string, file: File, note: string | null) {
  await assertGuardianOf(guardianId, learnerId);
  const doc = await uploadDocument({ ownerId: guardianId, kind: "guardianship_evidence", file });
  try {
    await db.transaction(async (tx) => {
      const now = new Date();
      const [row] = await tx
        .insert(verificationRequests)
        .values({ userId: guardianId, learnerId, kind: "guardianship", roleContext: "guardian", status: "under_review", documentDocId: doc.id, provider: "manual", reviewNote: note?.slice(0, 500) || null, submittedAt: now })
        .returning({ id: verificationRequests.id });
      await tx.update(learnerGuardians).set({ evidenceDocId: doc.id, authority: "pending" }).where(and(eq(learnerGuardians.learnerId, learnerId), eq(learnerGuardians.guardianId, guardianId)));
      await audit({ actorId: guardianId, action: "verification.guardianship_submitted", targetType: "verification", targetId: row.id, after: { learnerId } }, tx);
    });
  } catch (e) {
    await discardDocument(doc.id).catch(() => {});
    throw e;
  }
}

/** Guardian uploads a ward's age evidence (birth certificate or school record). */
export async function submitAgeEvidence(guardianId: string, learnerId: string, file: File) {
  await assertGuardianOf(guardianId, learnerId);
  const doc = await uploadDocument({ ownerId: guardianId, kind: "age_evidence", file });
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(verificationRequests)
        .values({ userId: guardianId, learnerId, kind: "learner_age", roleContext: "guardian", status: "under_review", documentDocId: doc.id, provider: "manual", submittedAt: new Date() })
        .returning({ id: verificationRequests.id });
      await tx.update(learners).set({ ageEvidence: "document_submitted", ageEvidenceDocId: doc.id, updatedAt: new Date() }).where(eq(learners.id, learnerId));
      await audit({ actorId: guardianId, action: "verification.age_submitted", targetType: "verification", targetId: row.id, after: { learnerId } }, tx);
    });
  } catch (e) {
    await discardDocument(doc.id).catch(() => {});
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Admin review                                                        */
/* ------------------------------------------------------------------ */

export const QUEUE_FILTERS = ["open", "under_review", "needs_info", "verified", "rejected", "suspended", "expired", "all"] as const;

export async function verificationQueue(actor: AdminActor, filter: (typeof QUEUE_FILTERS)[number] = "open", kind?: string) {
  requirePermission(actor, "verification.review");
  const conds = [isNotNull(verificationRequests.submittedAt)];
  if (filter === "open") conds.push(inArray(verificationRequests.status, ["under_review", "processing", "needs_info"]));
  else if (filter !== "all") conds.push(eq(verificationRequests.status, filter));
  if (kind === "identity" || kind === "guardianship" || kind === "learner_age") conds.push(eq(verificationRequests.kind, kind));
  const rows = await db
    .select({
      id: verificationRequests.id,
      kind: verificationRequests.kind,
      roleContext: verificationRequests.roleContext,
      status: verificationRequests.status,
      documentType: verificationRequests.documentType,
      provider: verificationRequests.provider,
      submittedAt: verificationRequests.submittedAt,
      decidedAt: verificationRequests.decidedAt,
      userId: users.id,
      userName: users.fullName,
      userEmail: users.email,
      learnerName: learners.fullName,
    })
    .from(verificationRequests)
    .innerJoin(users, eq(users.id, verificationRequests.userId))
    .leftJoin(learners, eq(learners.id, verificationRequests.learnerId))
    .where(and(...conds))
    .orderBy(filter === "open" ? verificationRequests.submittedAt : desc(verificationRequests.submittedAt))
    .limit(200);
  const counts = await db
    .select({ status: verificationRequests.status, n: sql<number>`count(*)::int` })
    .from(verificationRequests)
    .where(isNotNull(verificationRequests.submittedAt))
    .groupBy(verificationRequests.status);
  return { rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<Record<VerificationStatus, number>> };
}

export async function verificationCase(actor: AdminActor, id: string) {
  requirePermission(actor, "verification.review");
  const row = await db.query.verificationRequests.findFirst({ where: eq(verificationRequests.id, id) });
  if (!row) throw new DomainError("Case not found.", "not_found");
  const [user] = await db.select({ id: users.id, fullName: users.fullName, email: users.email, phone: users.phone, createdAt: users.createdAt, isTutor: users.isTutor, isGuardian: users.isGuardian }).from(users).where(eq(users.id, row.userId));
  const learner = row.learnerId ? await db.query.learners.findFirst({ where: eq(learners.id, row.learnerId) }) : null;
  const history = await db
    .select({ id: verificationRequests.id, kind: verificationRequests.kind, status: verificationRequests.status, submittedAt: verificationRequests.submittedAt, reviewNote: verificationRequests.reviewNote })
    .from(verificationRequests)
    .where(and(eq(verificationRequests.userId, row.userId), isNotNull(verificationRequests.submittedAt)))
    .orderBy(desc(verificationRequests.submittedAt))
    .limit(10);
  const { documentNumberEnc: _enc, challengeNonce: _n, ...safe } = row;
  void _enc;
  void _n;
  return { request: safe, user, learner, history };
}

/** Show a reviewer the full document number. Every reveal is audited. */
export async function revealDocumentNumber(actor: AdminActor, id: string): Promise<string> {
  requirePermission(actor, "verification.review");
  const row = await db.query.verificationRequests.findFirst({ where: eq(verificationRequests.id, id) });
  if (!row?.documentNumberEnc) throw new DomainError("No document number on this case.");
  await audit({ actorId: actor.id, actorRole: actor.adminRole ?? undefined, action: "verification.number_revealed", targetType: "verification", targetId: id });
  return decryptSecret(row.documentNumberEnc);
}

export const DECISIONS = ["verified", "rejected", "needs_info", "suspended"] as const;
export type Decision = (typeof DECISIONS)[number];

export async function decideVerification(actor: AdminActor, id: string, decision: Decision, note: string) {
  const role = requirePermission(actor, "verification.review");
  const text = note.trim();
  if (decision !== "verified" && text.length < 5) throw new DomainError("Write a short note the person will see, explaining what to do next.");
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(verificationRequests).where(eq(verificationRequests.id, id)).for("update");
    if (!row || !row.submittedAt) throw new DomainError("Case not found.", "not_found");
    if (row.userId === actor.id) throw new DomainError("You cannot decide your own verification.", "forbidden");
    const open = ["under_review", "processing", "needs_info"].includes(row.status);
    if (decision === "suspended" ? !(open || row.status === "verified") : !open) throw new DomainError(`This case is already ${STATUS_LABELS[row.status].toLowerCase()}.`);
    const now = new Date();
    await tx
      .update(verificationRequests)
      .set({ status: decision, reviewerId: actor.id, reviewNote: text || null, decidedAt: now, expiresAt: decision === "verified" ? new Date(now.getTime() + VERIFIED_FOR_MS) : row.expiresAt, updatedAt: now })
      .where(eq(verificationRequests.id, id));

    if (row.kind === "identity" && row.roleContext === "tutor") {
      await tx
        .update(tutorProfiles)
        .set({ identityStatus: decision === "verified" ? "verified" : decision === "needs_info" ? "needs_info" : "rejected", identityReviewNote: text || null, updatedAt: now })
        .where(eq(tutorProfiles.userId, row.userId));
    }
    if (row.kind === "guardianship" && row.learnerId) {
      await tx
        .update(learnerGuardians)
        .set({ authority: decision === "verified" ? "verified" : decision === "needs_info" ? "pending" : "rejected" })
        .where(and(eq(learnerGuardians.learnerId, row.learnerId), eq(learnerGuardians.guardianId, row.userId)));
    }
    if (row.kind === "learner_age" && row.learnerId) {
      await tx.update(learners).set({ ageEvidence: decision === "verified" ? "document_verified" : "declared", updatedAt: now }).where(eq(learners.id, row.learnerId));
    }
    const what = row.kind === "identity" ? "identity check" : row.kind === "guardianship" ? "guardian evidence" : "learner age evidence";
    const title = decision === "verified" ? `Your ${what} was approved` : decision === "needs_info" ? `We need more for your ${what}` : decision === "suspended" ? `Your ${what} was suspended` : `Your ${what} was not approved`;
    await notify({ userId: row.userId, type: "verification.decided", title, body: text || "Thank you. Your verification is complete.", href: row.kind === "identity" ? "/verify" : "/dashboard/learners", dedupeKey: `verification:${id}:${decision}:${now.getTime()}` }, tx);
    await audit({ actorId: actor.id, actorRole: role, action: `verification.${decision}`, targetType: "verification", targetId: id, before: { status: row.status }, after: { status: decision, note: text || null, kind: row.kind } }, tx);
  });
}

/* ------------------------------------------------------------------ */
/* Housekeeping (daily cron)                                           */
/* ------------------------------------------------------------------ */

/** Mark lapsed verifications expired, and delete camera frames 30 days after a decision. */
export async function verificationHousekeeping(): Promise<{ expired: number; framesPurged: number }> {
  const now = new Date();
  const expired = await db
    .update(verificationRequests)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(verificationRequests.status, "verified"), lt(verificationRequests.expiresAt, now)))
    .returning({ id: verificationRequests.id });

  const cutoff = new Date(now.getTime() - FRAME_RETENTION_DAYS * 86_400_000);
  const due = await db
    .select({ id: verificationRequests.id, frameDocIds: verificationRequests.frameDocIds })
    .from(verificationRequests)
    .where(and(isNull(verificationRequests.evidencePurgedAt), lt(verificationRequests.decidedAt, cutoff), sql`cardinality(${verificationRequests.frameDocIds}) > 0`))
    .limit(200);
  let framesPurged = 0;
  for (const r of due) {
    const removed = await db.transaction(async (tx) => {
      const out = [];
      for (const docId of r.frameDocIds) {
        const gone = await markDocumentDeleted(docId, tx);
        if (gone) out.push(gone);
      }
      await tx.update(verificationRequests).set({ frameDocIds: [], evidencePurgedAt: now, updatedAt: now }).where(eq(verificationRequests.id, r.id));
      await audit({ actorId: null, action: "verification.frames_purged", targetType: "verification", targetId: r.id, after: { frames: r.frameDocIds.length } }, tx);
      return out;
    });
    for (const o of removed) await deleteDocument(o.storageKey, o.downloadUrl).catch((e) => console.error("blob delete failed", e));
    framesPurged += removed.length;
  }
  return { expired: expired.length, framesPurged };
}
