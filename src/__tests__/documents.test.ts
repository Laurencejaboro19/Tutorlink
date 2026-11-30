import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

/** Point the local-disk backend at a scratch folder before anything imports/uses it. */
const UPLOADS_DIR = path.join(os.tmpdir(), `tutorlink-uploads-test-${process.pid}`);
process.env.UPLOADS_DIR = UPLOADS_DIR;
delete process.env.BLOB_READ_WRITE_TOKEN;

import { db } from "@/db";
import { auditLogs, documents, tutorProfiles, tutorQualifications } from "@/db/schema";
import { AuthError } from "@/lib/auth";
import { MAX_DOCUMENT_BYTES } from "@/lib/document-types";
import { DomainError } from "@/lib/result";
import {
  documentRefFor,
  getDocumentForViewer,
  listDocuments,
  openDocumentForViewer,
  parseDocumentRef,
  softDeleteDocument,
  uploadDocument,
} from "@/server/documents";
import { addQualification, removeQualification, replaceQualificationDocument, submitIdentity } from "@/server/tutor-profile";
import { createUser, truncateAll } from "./setup";

const PDF_BYTES = Buffer.from("%PDF-1.7\nidentity evidence\n%%EOF\n");

function pdf(name = "id-card.pdf", bytes: Buffer = PDF_BYTES) {
  return new File([new Uint8Array(bytes)], name, { type: "application/pdf" });
}

/** The storage key never leaves the service, so the test reads it straight from the row. */
async function storedRow(documentId: string) {
  const row = await db.query.documents.findFirst({ where: eq(documents.id, documentId) });
  if (!row) throw new Error("document row missing");
  return row;
}

function absolutePathOf(storageKey: string) {
  return path.join(UPLOADS_DIR, storageKey);
}

async function tutorWithIdentity(status: "not_submitted" | "needs_info" | "verified" = "not_submitted") {
  const user = await createUser({ isTutor: true, name: "Doc Tutor" });
  await db.insert(tutorProfiles).values({ userId: user.id, bio: "Tutor used in document tests, long enough for validation.", identityStatus: status });
  return user;
}

afterAll(async () => {
  await rm(UPLOADS_DIR, { recursive: true, force: true });
});

describe("document upload validation", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("rejects a file over the 8 MB limit", async () => {
    const owner = await createUser({ isTutor: true });
    const big = new File([new Uint8Array(MAX_DOCUMENT_BYTES + 1)], "huge.pdf", { type: "application/pdf" });
    await expect(uploadDocument({ ownerId: owner.id, kind: "identity", file: big })).rejects.toBeInstanceOf(DomainError);
    expect(await db.select().from(documents)).toHaveLength(0);
  });

  it("rejects a disallowed content type", async () => {
    const owner = await createUser({ isTutor: true });
    const exe = new File([new Uint8Array(Buffer.from("MZ"))], "payload.exe", { type: "application/x-msdownload" });
    await expect(uploadDocument({ ownerId: owner.id, kind: "identity", file: exe })).rejects.toBeInstanceOf(DomainError);
    const docx = new File([new Uint8Array(Buffer.from("x"))], "cert.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    await expect(uploadDocument({ ownerId: owner.id, kind: "qualification", file: docx })).rejects.toBeInstanceOf(DomainError);
    expect(await db.select().from(documents)).toHaveLength(0);
  });

  it("stores the bytes and inserts a row on the happy path", async () => {
    const owner = await createUser({ isTutor: true });
    const meta = await uploadDocument({ ownerId: owner.id, kind: "identity", file: pdf("My ID Card!!.pdf") });

    expect(meta.ownerId).toBe(owner.id);
    expect(meta.kind).toBe("identity");
    expect(meta.contentType).toBe("application/pdf");
    expect(meta.sizeBytes).toBe(PDF_BYTES.length);
    expect(meta.originalName).toBe("My-ID-Card.pdf"); // sanitised
    expect(meta.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    // Metadata handed to callers must not carry the storage key or the blob URL.
    expect(Object.keys(meta)).not.toContain("storageKey");
    expect(Object.keys(meta)).not.toContain("downloadUrl");

    const row = await storedRow(meta.id);
    expect(row.downloadUrl).toBeNull(); // local backend
    expect(row.storageKey.startsWith(`${row.storageKey.split("/")[0]}/`)).toBe(true);
    expect(existsSync(absolutePathOf(row.storageKey))).toBe(true);

    const opened = await openDocumentForViewer(meta.id, { id: owner.id });
    expect(opened.bytes.equals(PDF_BYTES)).toBe(true);
    expect(opened.contentType).toBe("application/pdf");
  });

  it("enforces the hourly upload limit per user", async () => {
    const owner = await createUser({ isTutor: true });
    for (let i = 0; i < 10; i++) await uploadDocument({ ownerId: owner.id, kind: "qualification", file: pdf(`cert-${i}.pdf`) });
    await expect(uploadDocument({ ownerId: owner.id, kind: "qualification", file: pdf("cert-11.pdf") })).rejects.toBeInstanceOf(DomainError);
    expect(await listDocuments(owner.id)).toHaveLength(10);
  });
});

describe("document access control", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("lets the owner fetch and refuses a different user", async () => {
    const owner = await createUser({ isTutor: true });
    const other = await createUser({ isStudent: true });
    const meta = await uploadDocument({ ownerId: owner.id, kind: "identity", file: pdf() });

    expect((await getDocumentForViewer(meta.id, { id: owner.id })).id).toBe(meta.id);
    await expect(getDocumentForViewer(meta.id, { id: other.id })).rejects.toBeInstanceOf(AuthError);
    await expect(openDocumentForViewer(meta.id, { id: other.id, adminRole: null })).rejects.toBeInstanceOf(AuthError);
  });

  it("refuses a finance admin and allows a moderator, auditing the moderator's view", async () => {
    const owner = await createUser({ isTutor: true });
    const finance = await createUser({ adminRole: "finance" });
    const moderator = await createUser({ adminRole: "moderator" });
    const meta = await uploadDocument({ ownerId: owner.id, kind: "identity", file: pdf() });

    await expect(getDocumentForViewer(meta.id, { id: finance.id, adminRole: "finance" })).rejects.toBeInstanceOf(AuthError);
    await expect(openDocumentForViewer(meta.id, { id: finance.id, adminRole: "finance" })).rejects.toBeInstanceOf(AuthError);
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, "admin.document.viewed"))).toHaveLength(0);

    const opened = await openDocumentForViewer(meta.id, { id: moderator.id, adminRole: "moderator" });
    expect(opened.bytes.equals(PDF_BYTES)).toBe(true);
    const trail = await db.select().from(auditLogs).where(and(eq(auditLogs.action, "admin.document.viewed"), eq(auditLogs.targetId, meta.id)));
    expect(trail).toHaveLength(1);
    expect(trail[0].actorId).toBe(moderator.id);
    expect(trail[0].actorRole).toBe("moderator");

    // The owner reading their own document is not an admin access event.
    await openDocumentForViewer(meta.id, { id: owner.id });
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, "admin.document.viewed"))).toHaveLength(1);
  });

  it("hides a soft-deleted document from everyone and removes the object", async () => {
    const owner = await createUser({ isTutor: true });
    const meta = await uploadDocument({ ownerId: owner.id, kind: "qualification", file: pdf("degree.pdf") });
    const row = await storedRow(meta.id);
    expect(existsSync(absolutePathOf(row.storageKey))).toBe(true);

    await softDeleteDocument(meta.id, { id: owner.id });

    expect(existsSync(absolutePathOf(row.storageKey))).toBe(false);
    expect((await storedRow(meta.id)).deletedAt).not.toBeNull();
    await expect(getDocumentForViewer(meta.id, { id: owner.id })).rejects.toBeInstanceOf(DomainError);
    expect(await listDocuments(owner.id)).toHaveLength(0);
  });

  it("only the owner or a super admin may delete", async () => {
    const owner = await createUser({ isTutor: true });
    const moderator = await createUser({ adminRole: "moderator" });
    const meta = await uploadDocument({ ownerId: owner.id, kind: "identity", file: pdf() });
    await expect(softDeleteDocument(meta.id, { id: moderator.id, adminRole: "moderator" })).rejects.toBeInstanceOf(AuthError);
    const superAdmin = await createUser({ adminRole: "super" });
    await softDeleteDocument(meta.id, { id: superAdmin.id, adminRole: "super" });
    expect((await storedRow(meta.id)).deletedAt).not.toBeNull();
  });
});

describe("identity submission with a file", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("stores doc:<uuid> and queues the submission for review", async () => {
    const tutor = await tutorWithIdentity("not_submitted");
    await submitIdentity(tutor.id, { documentType: "nin", documentNumber: "AB1234567", file: pdf("nin.pdf") });

    const p = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutor.id) });
    const [doc] = await listDocuments(tutor.id, "identity");
    expect(p?.identityStatus).toBe("pending");
    expect(p?.identityDocumentRef).toBe(documentRefFor(doc.id));
    expect(parseDocumentRef(p?.identityDocumentRef)).toEqual({ kind: "document", documentId: doc.id });
  });

  it("still accepts a text-only submission when no file is given", async () => {
    const tutor = await tutorWithIdentity("not_submitted");
    await submitIdentity(tutor.id, { documentType: "passport", documentNumber: "A01234567" });
    const p = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutor.id) });
    expect(p?.identityStatus).toBe("pending");
    expect(p?.identityDocumentRef).toBe("A01234567");
    expect(parseDocumentRef(p?.identityDocumentRef)).toEqual({ kind: "text", text: "A01234567" });
    expect(await listDocuments(tutor.id)).toHaveLength(0);
  });

  it("resets the status to pending and soft-deletes the superseded document", async () => {
    const tutor = await tutorWithIdentity("not_submitted");
    await submitIdentity(tutor.id, { documentType: "nin", documentNumber: "AB1234567", file: pdf("first.pdf") });
    const [first] = await listDocuments(tutor.id, "identity");
    const firstRow = await storedRow(first.id);

    // The reviewer asks for a clearer scan.
    await db.update(tutorProfiles).set({ identityStatus: "needs_info", identityReviewNote: "The photo page is too dark." }).where(eq(tutorProfiles.userId, tutor.id));

    await submitIdentity(tutor.id, { documentType: "nin", documentNumber: "AB1234567", file: pdf("second.pdf") });

    const p = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutor.id) });
    const live = await listDocuments(tutor.id, "identity");
    expect(p?.identityStatus).toBe("pending");
    expect(p?.identityReviewNote).toBeNull();
    expect(live).toHaveLength(1);
    expect(live[0].id).not.toBe(first.id);
    expect(p?.identityDocumentRef).toBe(documentRefFor(live[0].id));
    expect((await storedRow(first.id)).deletedAt).not.toBeNull();
    expect(existsSync(absolutePathOf(firstRow.storageKey))).toBe(false);
  });

  it("keeps the existing guards: no resubmission while pending or verified, and no orphan upload", async () => {
    const tutor = await tutorWithIdentity("verified");
    await expect(submitIdentity(tutor.id, { documentType: "nin", documentNumber: "AB1234567", file: pdf() })).rejects.toBeInstanceOf(DomainError);
    expect(await db.select().from(documents)).toHaveLength(0);

    const pendingTutor = await tutorWithIdentity("not_submitted");
    await submitIdentity(pendingTutor.id, { documentType: "nin", documentNumber: "AB1234567", file: pdf() });
    await expect(submitIdentity(pendingTutor.id, { documentType: "nin", documentNumber: "AB1234567", file: pdf("again.pdf") })).rejects.toBeInstanceOf(DomainError);
    expect(await listDocuments(pendingTutor.id, "identity")).toHaveLength(1);
  });
});

describe("qualification evidence", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("attaches an optional file and replaces it while the entry is not verified", async () => {
    const tutor = await tutorWithIdentity("verified");
    const textOnly = await addQualification(tutor.id, { title: "B.Sc. Mathematics", institution: "University of Benin", yearObtained: 2019, file: null });
    expect(textOnly.documentRef).toBeNull();

    const withFile = await addQualification(tutor.id, { title: "PGDE", institution: "NTI", yearObtained: 2021, file: pdf("pgde.pdf") });
    const first = parseDocumentRef(withFile.documentRef);
    expect(first?.kind).toBe("document");

    await db.update(tutorQualifications).set({ status: "needs_info", reviewNote: "Scan the second page too." }).where(eq(tutorQualifications.id, withFile.id));
    await replaceQualificationDocument(tutor.id, withFile.id, pdf("pgde-full.pdf"));

    const after = await db.query.tutorQualifications.findFirst({ where: eq(tutorQualifications.id, withFile.id) });
    expect(after?.status).toBe("pending");
    expect(after?.reviewNote).toBeNull();
    expect(after?.documentRef).not.toBe(withFile.documentRef);
    if (first?.kind === "document") expect((await storedRow(first.documentId)).deletedAt).not.toBeNull();
  });

  it("refuses to replace the file on a verified qualification, and another tutor cannot replace it at all", async () => {
    const tutor = await tutorWithIdentity("verified");
    const intruder = await tutorWithIdentity("verified");
    const q = await addQualification(tutor.id, { title: "TRCN licence", institution: "TRCN", yearObtained: 2022, file: pdf("trcn.pdf") });
    await db.update(tutorQualifications).set({ status: "verified" }).where(eq(tutorQualifications.id, q.id));

    await expect(replaceQualificationDocument(tutor.id, q.id, pdf("new.pdf"))).rejects.toBeInstanceOf(DomainError);
    await expect(replaceQualificationDocument(intruder.id, q.id, pdf("new.pdf"))).rejects.toBeInstanceOf(DomainError);
    const after = await db.query.tutorQualifications.findFirst({ where: eq(tutorQualifications.id, q.id) });
    expect(after?.documentRef).toBe(q.documentRef);
    // The rejected uploads left nothing behind for either user.
    expect(await listDocuments(tutor.id, "qualification")).toHaveLength(1);
    expect(await listDocuments(intruder.id, "qualification")).toHaveLength(0);
  });

  it("soft-deletes the attached file when the qualification is removed", async () => {
    const tutor = await tutorWithIdentity("verified");
    const q = await addQualification(tutor.id, { title: "B.Ed", institution: "UNIBEN", yearObtained: 2018, file: pdf("bed.pdf") });
    const ref = parseDocumentRef(q.documentRef);
    if (ref?.kind !== "document") throw new Error("expected an uploaded file");
    const row = await storedRow(ref.documentId);

    await removeQualification(tutor.id, q.id);

    expect((await storedRow(ref.documentId)).deletedAt).not.toBeNull();
    expect(existsSync(absolutePathOf(row.storageKey))).toBe(false);
  });
});

describe("parseDocumentRef", () => {
  it("reads uploaded references", () => {
    const id = "3f3a1d2e-7c4b-4a21-9f8e-0b1c2d3e4f50";
    expect(parseDocumentRef(`doc:${id}`)).toEqual({ kind: "document", documentId: id });
    expect(parseDocumentRef(`DOC:${id.toUpperCase()}`)).toEqual({ kind: "document", documentId: id });
    expect(parseDocumentRef(` doc:${id} `)).toEqual({ kind: "document", documentId: id });
    expect(documentRefFor(id)).toBe(`doc:${id}`);
  });

  it("keeps legacy free text renderable", () => {
    // Values typed by tutors before uploads existed must still show on both pages.
    expect(parseDocumentRef("NIN 12345678901")).toEqual({ kind: "text", text: "NIN 12345678901" });
    expect(parseDocumentRef("Certificate no. 12345, original available")).toEqual({ kind: "text", text: "Certificate no. 12345, original available" });
    expect(parseDocumentRef("private/nin/abc")).toEqual({ kind: "text", text: "private/nin/abc" });
    // A malformed prefix is text, not a dangling document id.
    expect(parseDocumentRef("doc:not-a-uuid")).toEqual({ kind: "text", text: "doc:not-a-uuid" });
  });

  it("treats empty values as no reference", () => {
    expect(parseDocumentRef(null)).toBeNull();
    expect(parseDocumentRef(undefined)).toBeNull();
    expect(parseDocumentRef("   ")).toBeNull();
  });
});
