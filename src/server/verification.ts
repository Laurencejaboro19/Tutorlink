import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { auditLogs, documents, learnerGuardians, learners, tutorProfiles, users, verificationRequests } from "@/db/schema";
import { audit } from "@/lib/audit";
import { safeEqual } from "@/lib/auth";
import { deleteDocument } from "@/lib/blob";
import { decryptSecret, encryptSecret, keyedHash } from "@/lib/crypto";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { getSetting } from "@/lib/settings";
import { missingFor, roleRequirements, syncVerification, type VerifyRole } from "@/server/access";
import { requirePermission, type AdminActor } from "@/server/admin";
import { discardDocument, markDocumentDeleted, uploadDocument } from "@/server/documents";
import { automaticChecks, type AutoChecks } from "@/server/identity-checks";
import { assessLiveness, type LivenessEvidence } from "@/server/liveness";
import * as rekognition from "@/server/providers/rekognition";
import { ServiceError } from "@/server/services";
import { approveIfComplete } from "@/server/verification-admin";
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

/** Bump the version whenever the wording changes; it is stored with each submission. */
export const IDENTITY_CONSENT_VERSION = "2026-12";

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

/** The one "step" of a check that AWS runs in the browser instead of our own movements. */
const PROVIDER_STEP = "provider_camera";

/** A certified camera check, when one is switched on. After two failures today, or when it is down, our own camera step and a reviewer take over. */
async function providerCamera(userId: string, nonce: string) {
  if ((await automaticChecks())?.liveness !== "aws") return null;
  if ((await db.$count(auditLogs, and(eq(auditLogs.actorId, userId), eq(auditLogs.action, "verification.camera_failed"), gt(auditLogs.createdAt, new Date(Date.now() - 86_400_000))))) >= 2) return null;
  return rekognition.createSession(nonce).catch((e) => {
    if (e instanceof ServiceError) return null;
    throw e;
  });
}

export async function startIdentityCheck(user: { id: string; isTutor: boolean; isGuardian: boolean }, roleContext: RoleContext) {
  if (roleContext === "tutor" && !user.isTutor) throw new DomainError("Only tutors can verify as a tutor.");
  if (roleContext === "guardian" && !user.isGuardian) throw new DomainError("Add a learner first to verify as a guardian.");
  const self = await db.query.learners.findFirst({ where: and(eq(learners.userId, user.id), eq(learners.kind, "self")) });
  if (self?.dateOfBirth) {
    if (ageOn(self.dateOfBirth) < ADULT_AGE) throw new DomainError("Identity checks are for adults. A parent or guardian manages verification for learners under 18.", "minor");
  }
  const current = await identityStatusFor(user.id);
  const needsCamera = (await roleRequirements())[roleContext].includes("liveness");
  // Someone verified without the camera (an adult student, say) may come back for it as a tutor or guardian.
  if (current.status === "verified" && !(needsCamera && (await missingFor(db, user.id, roleContext)).some((c) => c.key === "liveness"))) throw new DomainError("Your identity is already verified.");
  if (current.status === "under_review" || current.status === "processing") throw new DomainError("Your last submission is still being reviewed.");
  if (current.status === "suspended") throw new DomainError("Your verification is suspended. Contact support.");
  if (!(await rateLimit(`idv:start:${user.id}`, 8, 86_400))) throw new DomainError("You have started a lot of checks today. Try again tomorrow.", "rate_limited");

  const nonce = randomBytes(24).toString("base64url");
  // No camera step, and so no biometric data, unless this role's rules ask for it.
  const camera = needsCamera ? await providerCamera(user.id, nonce) : null;
  const steps = camera ? [PROVIDER_STEP] : needsCamera ? issueChallengeSteps() : [];
  const now = new Date();
  return db.transaction(async (tx) => {
    const [draft] = await tx
      .select({ id: verificationRequests.id })
      .from(verificationRequests)
      .where(and(eq(verificationRequests.userId, user.id), eq(verificationRequests.kind, "identity"), isNull(verificationRequests.submittedAt)))
      .limit(1);
    let id = draft?.id;
    if (id) {
      await tx.update(verificationRequests).set({ roleContext, challengeNonce: nonce, challengeSteps: steps, challengeIssuedAt: now, providerRef: camera?.sessionId ?? null, updatedAt: now }).where(eq(verificationRequests.id, id));
    } else {
      const [row] = await tx
        .insert(verificationRequests)
        .values({ userId: user.id, kind: "identity", roleContext, status: "pending", challengeNonce: nonce, challengeSteps: steps, challengeIssuedAt: now, providerRef: camera?.sessionId ?? null })
        .returning({ id: verificationRequests.id });
      id = row.id;
    }
    await audit({ actorId: user.id, action: "verification.started", targetType: "verification", targetId: id, after: { roleContext } }, tx);
    return { id, nonce, steps, camera };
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
  input: { requestId: string; nonce: string; documentType: IdDocumentType; documentNumber: string; documentFile: File; frames: File[]; captureChecks?: string | null; liveness?: string | null },
) {
  const number = normaliseDocumentNumber(input.documentType, input.documentNumber);
  const req = await db.query.verificationRequests.findFirst({ where: and(eq(verificationRequests.id, input.requestId), eq(verificationRequests.userId, userId)) });
  if (!req || req.kind !== "identity" || req.submittedAt) throw new DomainError("That check has expired. Start again.", "stale");
  if (!req.challengeNonce || !safeEqual(req.challengeNonce, input.nonce)) throw new DomainError("That check has expired. Start again.", "stale");
  if (!req.challengeIssuedAt || Date.now() - req.challengeIssuedAt.getTime() > CHALLENGE_TTL_MS) throw new DomainError("That check took too long. Start again for a new set of movements.", "stale");
  const viaProvider = req.challengeSteps?.[0] === PROVIDER_STEP;
  const steps = viaProvider ? [] : (req.challengeSteps ?? []);
  if (input.frames.length !== steps.length) throw new DomainError("Some camera frames are missing. Start the camera step again.");
  const checks = parseCaptureChecks(input.captureChecks, steps.length);
  const evidence: LivenessEvidence | null = steps.length ? assessLiveness(input.liveness, steps, req.challengeIssuedAt) : null;
  const numberHash = keyedHash(`id-number:${input.documentType}`, number);

  const auto = await automaticChecks();
  const live = viaProvider ? await providerCameraResult(userId, req.providerRef) : null;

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
    if (live) {
      const m = await uploadDocument({ ownerId: userId, kind: "verification_frame", file: new File([new Uint8Array(live.picture)], "camera.jpg", { type: "image/jpeg" }) });
      uploaded.push(m.id);
      frameIds.push(m.id);
    }
    if (evidence) await refuseReusedFrames(frameIds);
    const provider = auto?.identity ?? auto?.liveness ?? "manual";
    await db.transaction(async (tx) => {
      const now = new Date();
      const [locked] = await tx.select().from(verificationRequests).where(eq(verificationRequests.id, req.id)).for("update");
      if (!locked || locked.submittedAt) throw new DomainError("That check was already submitted.");
      await tx
        .update(verificationRequests)
        .set({
          status: auto ? "processing" : "under_review",
          checkAttempts: 0,
          checkDueAt: auto ? now : null,
          documentType: input.documentType,
          documentNumberEnc: encryptSecret(number),
          documentNumberLast4: number.slice(-4),
          documentNumberHash: numberHash,
          documentDocId: doc.id,
          frameDocIds: frameIds,
          captureChecks: checks,
          challengeNonce: null,
          provider,
          providerRef: viaProvider ? req.providerRef : null,
          providerResult: live ? ({ live: live.check, problems: [], at: now.toISOString() } satisfies AutoChecks) : null,
          reviewNote: null,
          livenessStatus: evidence || live ? "captured" : "not_run",
          livenessMethod: live ? "aws_rekognition" : evidence ? (evidence.engine === "mediapipe" ? "mediapipe_active" : "manual_frames") : null,
          livenessEvidence: evidence,
          consentVersion: consentVersion(auto),
          consentAt: now,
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
      await audit({ actorId: userId, action: "verification.submitted", targetType: "verification", targetId: req.id, after: { documentType: input.documentType, frames: frameIds.length, provider, consentVersion: consentVersion(auto) } }, tx);
      await syncVerification(tx, userId, { actorId: userId });
    });
    return { checking: !!auto, id: req.id };
  } catch (e) {
    for (const id of uploaded) await discardDocument(id).catch(() => {});
    throw e;
  }
}

/** Names the outside services the person agreed to, so the record shows what they were told. */
export const consentVersion = (auto: { identity: string | null; liveness: string | null } | null) => [IDENTITY_CONSENT_VERSION, ...new Set([auto?.identity, auto?.liveness].filter(Boolean))].join("+").slice(0, 20);

async function providerCameraResult(userId: string, sessionId: string | null) {
  if (!sessionId) throw new DomainError("That check has expired. Start again.", "stale");
  const min = await getSetting("identity.liveness_min");
  let r: Awaited<ReturnType<typeof rekognition.sessionResult>>;
  try {
    r = await rekognition.sessionResult(sessionId);
  } catch (e) {
    if (e instanceof ServiceError) throw new DomainError("We could not read the camera check. Start the camera step again.", "liveness_provider");
    throw e;
  }
  if (!r.finished || !r.picture) throw new DomainError("The camera check did not finish. Start it again.", "liveness_provider");
  if ((r.score ?? 0) < min) {
    await audit({ actorId: userId, action: "verification.camera_failed", targetType: "user", targetId: userId, after: { score: r.score } });
    throw new DomainError("The camera check could not confirm a live person. Try again in brighter, even light, with your face inside the shape.", "liveness_failed");
  }
  return { picture: r.picture, check: { by: "AWS Rekognition", passed: true, score: r.score } };
}

/** Every automatic check passed: the identity and camera steps are accepted. Final approval still belongs to staff. */
export async function recordIdentityPass(tx: Tx, row: typeof verificationRequests.$inferSelect) {
  const now = new Date();
  const days = await getSetting("verification.valid_days");
  await tx.update(verificationRequests).set({ status: "verified", livenessStatus: "passed", faceMatchStatus: "provider_match", decidedAt: now, expiresAt: new Date(now.getTime() + days * 86_400_000), reviewNote: null, updatedAt: now }).where(eq(verificationRequests.id, row.id));
  if (row.roleContext === "tutor") await tx.update(tutorProfiles).set({ identityStatus: "verified", identityReviewNote: null, updatedAt: now }).where(eq(tutorProfiles.userId, row.userId));
  await notify({ userId: row.userId, type: "verification.decided", title: "Your identity check passed", body: "Thank you. Our team does the final approval once your other steps are done.", href: "/verify", dedupeKey: `verification:${row.id}:auto` }, tx);
  await audit({ actorId: null, action: "verification.auto_accepted", targetType: "verification", targetId: row.id, after: { status: "verified" } }, tx);
  await syncVerification(tx, row.userId, { actorId: null });
}

/** A camera picture that was ever uploaded before is a replay, whoever it belongs to. */
async function refuseReusedFrames(frameIds: string[]) {
  const mine = await db.select({ sum: documents.checksumSha256 }).from(documents).where(inArray(documents.id, frameIds));
  const sums = mine.map((d) => d.sum).filter((x): x is string => !!x);
  if (new Set(sums).size !== sums.length) throw new DomainError("Two of the camera pictures are the same. Start the camera step again.", "liveness_reuse");
  const [seen] = await db.select({ id: documents.id }).from(documents).where(and(inArray(documents.checksumSha256, sums), sql`${documents.id} not in (${sql.join(frameIds.map((f) => sql`${f}::uuid`), sql`, `)})`)).limit(1);
  if (seen) throw new DomainError("Those camera pictures were used before. Take new ones.", "liveness_reuse");
}

/** The person deletes their own camera pictures early. Allowed once the case is decided. */
export async function deleteMyFrames(userId: string): Promise<number> {
  const rows = await db
    .select({ id: verificationRequests.id })
    .from(verificationRequests)
    .where(and(eq(verificationRequests.userId, userId), isNotNull(verificationRequests.decidedAt), sql`${verificationRequests.status} not in ('under_review', 'processing')`, sql`cardinality(${verificationRequests.frameDocIds}) > 0`));
  let n = 0;
  for (const r of rows) n += await purgeFrames(r.id, userId);
  return n;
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
  const { documentNumberEnc: _enc, challengeNonce: _n, documentNumberHash: _h, ...safe } = row;
  void _enc;
  void _n;
  void _h;
  // One document on two accounts is the commonest sign of a second identity.
  const sameNumber = row.documentNumberHash
    ? await db
        .selectDistinct({ id: users.id, fullName: users.fullName })
        .from(verificationRequests)
        .innerJoin(users, eq(users.id, verificationRequests.userId))
        .where(and(eq(verificationRequests.documentNumberHash, row.documentNumberHash), sql`${verificationRequests.userId} <> ${row.userId}`))
        .limit(5)
    : [];
  return { request: safe, user, learner, history, sameNumber };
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

/**
 * A reviewer's decision on one submission. Identity, liveness and final approval are three
 * separate answers: accepting a document does not pass the camera check, and neither gives
 * access until every requirement of the role is met and someone gives final approval
 * (`finalApproval`, applied only where nothing is missing).
 */
export async function decideVerification(actor: AdminActor, id: string, decision: Decision, note: string, opts: { liveness?: "passed" | "failed"; finalApproval?: boolean } = {}): Promise<{ approvedRoles: VerifyRole[] }> {
  const role = requirePermission(actor, decision === "suspended" ? "verification.suspend" : "verification.review");
  const text = note.trim();
  if (decision !== "verified" && text.length < 5) throw new DomainError("Write a short note the person will see, explaining what to do next.");
  const validDays = await getSetting("verification.valid_days");
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(verificationRequests).where(eq(verificationRequests.id, id)).for("update");
    if (!row || !row.submittedAt) throw new DomainError("Case not found.", "not_found");
    if (row.userId === actor.id) throw new DomainError("You cannot decide your own verification.", "forbidden");
    const open = ["under_review", "processing", "needs_info"].includes(row.status);
    if (decision === "suspended" ? !(open || row.status === "verified") : !open) throw new DomainError(`This case is already ${STATUS_LABELS[row.status].toLowerCase()}.`);
    const now = new Date();
    const camera = row.kind === "identity" && row.livenessStatus === "captured";
    if (decision === "verified" && camera && !opts.liveness) throw new DomainError("Say whether the camera pictures show a live person who matches the document.", "liveness_answer");
    if (decision === "verified" && opts.liveness === "failed") throw new DomainError("The camera check did not match, so this cannot be verified. Ask for more information or reject it.", "liveness_answer");
    const live = camera ? (decision === "verified" ? "passed" : opts.liveness) : undefined;
    await tx
      .update(verificationRequests)
      .set({
        status: decision,
        reviewerId: actor.id,
        reviewNote: text || null,
        decidedAt: now,
        expiresAt: decision === "verified" ? new Date(now.getTime() + validDays * 86_400_000) : row.expiresAt,
        ...(live ? { livenessStatus: live, faceMatchStatus: live === "passed" ? "reviewer_match" : "reviewer_mismatch" } : {}),
        updatedAt: now,
      })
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
    await audit({ actorId: actor.id, actorRole: role, action: `verification.${decision}`, targetType: "verification", targetId: id, before: { status: row.status }, after: { status: decision, note: text || null, kind: row.kind, liveness: live ?? null } }, tx);
    if (row.kind !== "identity") return { approvedRoles: [] };
    await syncVerification(tx, row.userId, { actorId: actor.id });
    return { approvedRoles: decision === "verified" && opts.finalApproval ? await approveIfComplete(tx, actor, row.userId, text || null) : [] };
  });
}

/* ------------------------------------------------------------------ */
/* Housekeeping (daily cron)                                           */
/* ------------------------------------------------------------------ */

async function purgeFrames(requestId: string, actorId: string | null): Promise<number> {
  const removed = await db.transaction(async (tx) => {
    const [r] = await tx.select({ frameDocIds: verificationRequests.frameDocIds }).from(verificationRequests).where(eq(verificationRequests.id, requestId)).for("update");
    if (!r?.frameDocIds.length) return [];
    const out = [];
    for (const docId of r.frameDocIds) {
      const gone = await markDocumentDeleted(docId, tx);
      if (gone) out.push(gone);
    }
    const now = new Date();
    await tx.update(verificationRequests).set({ frameDocIds: [], captureChecks: null, evidencePurgedAt: now, updatedAt: now }).where(eq(verificationRequests.id, requestId));
    await audit({ actorId, action: "verification.frames_purged", targetType: "verification", targetId: requestId, after: { frames: r.frameDocIds.length } }, tx);
    return out;
  });
  for (const o of removed) await deleteDocument(o.storageKey, o.downloadUrl).catch((e) => console.error("blob delete failed", e));
  return removed.length;
}

/**
 * Mark lapsed checks expired, delete camera pictures after the configured number of days
 * (30 by default), and delete identity document files after theirs (365). The decision, the
 * document type and the last four characters stay as the record.
 */
export async function verificationHousekeeping(): Promise<{ expired: number; framesPurged: number; documentsPurged: number }> {
  const now = new Date();
  const [frameDays, docDays] = await Promise.all([getSetting("verification.frame_retention_days"), getSetting("verification.document_retention_days")]);
  const expired = await db
    .update(verificationRequests)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(verificationRequests.status, "verified"), lt(verificationRequests.expiresAt, now)))
    .returning({ id: verificationRequests.id });

  const due = await db
    .select({ id: verificationRequests.id })
    .from(verificationRequests)
    .where(and(isNull(verificationRequests.evidencePurgedAt), lt(verificationRequests.decidedAt, new Date(now.getTime() - frameDays * 86_400_000)), sql`cardinality(${verificationRequests.frameDocIds}) > 0`))
    .limit(200);
  let framesPurged = 0;
  for (const r of due) framesPurged += await purgeFrames(r.id, null);

  const oldDocs = await db
    .select({ id: verificationRequests.id, docId: verificationRequests.documentDocId })
    .from(verificationRequests)
    .where(and(eq(verificationRequests.kind, "identity"), isNotNull(verificationRequests.documentDocId), lt(verificationRequests.decidedAt, new Date(now.getTime() - docDays * 86_400_000))))
    .limit(200);
  let documentsPurged = 0;
  for (const r of oldDocs) {
    const gone = await db.transaction(async (tx) => {
      const out = await markDocumentDeleted(r.docId!, tx);
      await tx.update(verificationRequests).set({ documentDocId: null, updatedAt: now }).where(eq(verificationRequests.id, r.id));
      await audit({ actorId: null, action: "verification.document_purged", targetType: "verification", targetId: r.id }, tx);
      return out;
    });
    if (gone) {
      await deleteDocument(gone.storageKey, gone.downloadUrl).catch((e) => console.error("blob delete failed", e));
      documentsPurged++;
    }
  }
  return { expired: expired.length, framesPurged, documentsPurged };
}
