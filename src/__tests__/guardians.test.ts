import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { createUser, truncateAll } from "./setup";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("frame body")]);
const PDF = Buffer.from("%PDF-1.7\nid\n%%EOF\n");
const jpeg = (n: string) => new File([new Uint8Array(JPEG), new TextEncoder().encode(`${n}${Math.random()}`)], n, { type: "image/jpeg" });
const pdf = (n = "id.pdf") => new File([new Uint8Array(PDF)], n, { type: "application/pdf" });

async function svc() {
  return { ...(await import("@/server/learners")), ...(await import("@/server/verification")) };
}

function yearsAgo(n: number) {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return d.toISOString().slice(0, 10);
}

beforeEach(truncateAll);

describe("learners and guardians", () => {
  it("a guardian adds a ward and becomes a guardian/student account", async () => {
    const s = await svc();
    const g = await createUser({ isStudent: false });
    const id = await s.addWard(g.id, { fullName: "Ada Child", dateOfBirth: yearsAgo(9), relationship: "parent" });
    const wards = await s.listWards(g.id);
    expect(wards).toHaveLength(1);
    expect(wards[0]).toMatchObject({ id, isPrimary: true, authority: "pending", age: 9 });
    const u = await db.query.users.findFirst({ where: eq(schema.users.id, g.id) });
    expect(u?.isGuardian).toBe(true);
    expect(u?.isStudent).toBe(true);
  });

  it("a minor cannot register an adult self profile", async () => {
    const s = await svc();
    const u = await createUser({ roles: ["student"] });
    await expect(s.saveSelfLearner(u.id, { fullName: "Teen", dateOfBirth: yearsAgo(15) })).rejects.toThrow(/under 18/);
    await expect(s.saveSelfLearner(u.id, { fullName: "Adult", dateOfBirth: yearsAgo(20), institution: "UNIBEN" })).resolves.toBeTruthy();
  });

  it("someone who is not a guardian cannot see, edit or book for a ward", async () => {
    const s = await svc();
    const g = await createUser({ roles: ["student"] });
    const stranger = await createUser({ roles: ["student"] });
    const id = await s.addWard(g.id, { fullName: "Bola", relationship: "parent" });
    await expect(s.assertGuardianOf(stranger.id, id)).rejects.toThrow(/not a guardian/);
    await expect(s.updateWard(stranger.id, id, { fullName: "Hacked" })).rejects.toThrow(/not a guardian/);
    expect(await s.listWards(stranger.id)).toHaveLength(0);
  });

  it("co-guardian invites give nothing until accepted, and the last guardian cannot leave", async () => {
    const s = await svc();
    const g = await createUser({ roles: ["student"] });
    const other = await createUser({ roles: ["student"], email: "co@test.local" });
    const id = await s.addWard(g.id, { fullName: "Chidi", relationship: "parent" });
    // Same reply for an unknown address, so invites cannot probe for accounts.
    const unknown = await s.inviteCoGuardian(g.id, id, "nobody@test.local", "relative");
    const known = await s.inviteCoGuardian(g.id, id, "co@test.local", "parent");
    expect(known).toBe(unknown);
    await expect(s.assertGuardianOf(other.id, id)).rejects.toThrow();
    expect(await s.pendingGuardianInvites(other.id)).toHaveLength(1);
    await s.respondToGuardianInvite(other.id, id, true);
    await expect(s.assertGuardianOf(other.id, id)).resolves.toBeTruthy();
    // A non-primary guardian cannot remove the primary one.
    await expect(s.removeGuardianLink(other.id, id, g.id)).rejects.toThrow(/primary/);
    await s.removeGuardianLink(other.id, id, other.id);
    await expect(s.removeGuardianLink(g.id, id, g.id)).rejects.toThrow(/at least one guardian/);
  });

  it("closure is a request; only an admin closes, and nothing is deleted", async () => {
    const s = await svc();
    const g = await createUser({ roles: ["student"] });
    const admin = await createUser({ adminRole: "moderator" });
    const id = await s.addWard(g.id, { fullName: "Dayo", relationship: "parent" });
    await s.requestWardClosure(g.id, id, "Moved abroad");
    expect((await s.closureRequests()).map((c) => c.id)).toContain(id);
    await s.adminCloseLearner({ id: admin.id, adminRole: "moderator" }, id, "confirmed by phone");
    const row = await db.query.learners.findFirst({ where: eq(schema.learners.id, id) });
    expect(row?.status).toBe("closed");
    expect(await s.listWards(g.id)).toHaveLength(0);
  });
});

/** Pretend the camera steps were issued half a minute ago. */
async function ageChallenge(id: string) {
  await db.update(schema.verificationRequests).set({ challengeIssuedAt: new Date(Date.now() - 30_000) }).where(eq(schema.verificationRequests.id, id));
}

describe("identity verification", () => {
  it("validates document numbers", async () => {
    const s = await svc();
    expect(s.normaliseDocumentNumber("nin", "123 4567 8901")).toBe("12345678901");
    expect(() => s.normaliseDocumentNumber("nin", "1234")).toThrow(/11 digits/);
    expect(s.normaliseDocumentNumber("passport", "a12345678")).toBe("A12345678");
    expect(() => s.normaliseDocumentNumber("passport", "12345678")).toThrow();
  });

  it("issues a random step sequence that starts looking straight", async () => {
    const s = await svc();
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const steps = s.issueChallengeSteps();
      expect(steps[0]).toBe("look_straight");
      expect(new Set(steps).size).toBe(4);
      seen.add(steps.join(","));
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("runs start → submit → human decision, encrypts the number and syncs the tutor badge", async () => {
    const s = await svc();
    const tutor = await createUser({ isTutor: true });
    await db.insert(schema.tutorProfiles).values({ userId: tutor.id });
    const reviewer = await createUser({ adminRole: "verification" });
    const ch = await s.startIdentityCheck({ id: tutor.id, isTutor: true, isGuardian: false }, "tutor");
    expect(ch.steps).toHaveLength(4);
    // Answers sent seconds after the steps were issued are too quick to be a person.
    await expect(s.submitIdentityCheck(tutor.id, { requestId: ch.id, nonce: ch.nonce, documentType: "nin", documentNumber: "12345678901", documentFile: pdf(), frames: ch.steps.map((_, i) => jpeg(`f${i}.jpg`)) })).rejects.toThrow(/too quick/);
    await ageChallenge(ch.id);
    // A wrong nonce is refused.
    await expect(s.submitIdentityCheck(tutor.id, { requestId: ch.id, nonce: "wrong-nonce-value", documentType: "nin", documentNumber: "12345678901", documentFile: pdf(), frames: ch.steps.map((_, i) => jpeg(`f${i}.jpg`)) })).rejects.toThrow(/expired/);
    // Missing frames are refused.
    await expect(s.submitIdentityCheck(tutor.id, { requestId: ch.id, nonce: ch.nonce, documentType: "nin", documentNumber: "12345678901", documentFile: pdf(), frames: [jpeg("a.jpg")] })).rejects.toThrow(/missing/);
    await s.submitIdentityCheck(tutor.id, { requestId: ch.id, nonce: ch.nonce, documentType: "nin", documentNumber: "12345678901", documentFile: pdf(), frames: ch.steps.map((_, i) => jpeg(`f${i}.jpg`)), captureChecks: JSON.stringify(ch.steps.map((step) => ({ step, brightness: 120, sharpness: 300, faceInOval: true }))) });
    const row = await db.query.verificationRequests.findFirst({ where: eq(schema.verificationRequests.id, ch.id) });
    expect(row?.status).toBe("under_review");
    expect(row?.provider).toBe("manual");
    expect(row?.documentNumberEnc).not.toContain("12345678901");
    expect(row?.documentNumberLast4).toBe("8901");
    expect(row?.frameDocIds).toHaveLength(4);
    // The same request cannot be replayed.
    await expect(s.submitIdentityCheck(tutor.id, { requestId: ch.id, nonce: ch.nonce, documentType: "nin", documentNumber: "12345678901", documentFile: pdf(), frames: ch.steps.map((_, i) => jpeg(`f${i}.jpg`)) })).rejects.toThrow();
    // A user cannot start again while under review.
    await expect(s.startIdentityCheck({ id: tutor.id, isTutor: true, isGuardian: false }, "tutor")).rejects.toThrow(/being reviewed/);

    const actor = { id: reviewer.id, adminRole: "verification" as const };
    await expect(s.decideVerification(actor, ch.id, "rejected", "")).rejects.toThrow(/note/);
    await expect(s.decideVerification({ id: tutor.id, adminRole: "verification" }, ch.id, "verified", "")).rejects.toThrow(/own/);
    await expect(s.decideVerification({ id: reviewer.id, adminRole: "finance" }, ch.id, "verified", "")).rejects.toThrow();
    expect(await s.revealDocumentNumber(actor, ch.id)).toBe("12345678901");
    // The reviewer must say what they concluded about the camera steps.
    await expect(s.decideVerification(actor, ch.id, "verified", "")).rejects.toThrow();
    await s.decideVerification(actor, ch.id, "verified", "", { liveness: "passed" });
    const status = await s.identityStatusFor(tutor.id);
    expect(status.status).toBe("verified");
    const tp = await db.query.tutorProfiles.findFirst({ where: eq(schema.tutorProfiles.userId, tutor.id) });
    expect(tp?.identityStatus).toBe("verified");
    const audits = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.targetId, ch.id)));
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(["verification.submitted", "verification.number_revealed", "verification.verified"]));
  });

  it("a student needs no camera, and one decision with final approval opens access", async () => {
    const s = await svc();
    const { isVerified } = await import("@/server/access");
    const u = await createUser({ roles: ["student"], unverified: true });
    const reviewer = await createUser({ adminRole: "verification" });
    const ch = await s.startIdentityCheck({ id: u.id, isTutor: false, isGuardian: false }, "student");
    expect(ch.steps).toHaveLength(0);
    await s.submitIdentityCheck(u.id, { requestId: ch.id, nonce: ch.nonce, documentType: "passport", documentNumber: "A12345678", documentFile: pdf(), frames: [] });
    expect(await isVerified(u.id, ["student"])).toBe(false);
    const r = await s.decideVerification({ id: reviewer.id, adminRole: "verification" }, ch.id, "verified", "", { finalApproval: true });
    expect(r.approvedRoles).toEqual(["student"]);
    expect(await isVerified(u.id, ["student"])).toBe(true);
    // The same document on another account is shown to the reviewer.
    const v = await createUser({ roles: ["student"], unverified: true });
    const ch2 = await s.startIdentityCheck({ id: v.id, isTutor: false, isGuardian: false }, "student");
    await s.submitIdentityCheck(v.id, { requestId: ch2.id, nonce: ch2.nonce, documentType: "passport", documentNumber: "A12345678", documentFile: pdf(), frames: [] });
    const [one, two] = await db.select({ h: schema.verificationRequests.documentNumberHash }).from(schema.verificationRequests).where(eq(schema.verificationRequests.kind, "identity"));
    expect(one.h).toBeTruthy();
    expect(one.h).toBe(two.h);
  });

  it("refuses identity checks for a learner under 18", async () => {
    const s = await svc();
    const u = await createUser({ roles: ["student"] });
    await db.insert(schema.learners).values({ kind: "self", userId: u.id, createdBy: u.id, fullName: "Young", dateOfBirth: yearsAgo(16) });
    await expect(s.startIdentityCheck({ id: u.id, isTutor: false, isGuardian: false }, "student")).rejects.toThrow(/adults/);
  });

  it("guardianship evidence review updates the guardian's authority; frames are purged after 30 days", async () => {
    const s = await svc();
    const g = await createUser({ roles: ["student"] });
    const reviewer = await createUser({ adminRole: "verification" });
    const id = await s.addWard(g.id, { fullName: "Efe", relationship: "parent" });
    await s.submitGuardianshipEvidence(g.id, id, pdf("birth.pdf"), "birth certificate");
    const [req] = await db.select().from(schema.verificationRequests).where(eq(schema.verificationRequests.learnerId, id));
    await s.decideVerification({ id: reviewer.id, adminRole: "verification" }, req.id, "verified", "");
    const [link] = await db.select().from(schema.learnerGuardians).where(eq(schema.learnerGuardians.learnerId, id));
    expect(link.authority).toBe("verified");

    // Purge: an identity case decided 31 days ago loses its frames.
    const u = await createUser({ isStudent: true });
    const ch = await s.startIdentityCheck({ id: u.id, isTutor: false, isGuardian: true }, "guardian");
    await ageChallenge(ch.id);
    await s.submitIdentityCheck(u.id, { requestId: ch.id, nonce: ch.nonce, documentType: "passport", documentNumber: "A12345678", documentFile: pdf(), frames: ch.steps.map((_, i) => jpeg(`f${i}.jpg`)) });
    await s.decideVerification({ id: reviewer.id, adminRole: "verification" }, ch.id, "rejected", "Document photo unreadable");
    await db.update(schema.verificationRequests).set({ decidedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(schema.verificationRequests.id, ch.id));
    const out = await s.verificationHousekeeping();
    expect(out.framesPurged).toBe(4);
    const after = await db.query.verificationRequests.findFirst({ where: eq(schema.verificationRequests.id, ch.id) });
    expect(after?.frameDocIds).toHaveLength(0);
    expect(after?.evidencePurgedAt).toBeTruthy();
  });
});
