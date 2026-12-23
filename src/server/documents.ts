import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { asMember } from "@/db/member";
import { db, type Tx } from "@/db";
import { documents } from "@/db/schema";
import { audit } from "@/lib/audit";
import { AuthError } from "@/lib/auth";
import { effectivePermissions, type AdminRole, type Permission } from "@/lib/permissions";
import { buildStorageKey, deleteDocument, getDocument, putDocument, sanitiseFileName } from "@/lib/blob";
import {
  ALLOWED_DOCUMENT_TYPES,
  ALLOWED_IMAGE_TYPES,
  DOCUMENT_TYPES_LABEL,
  IMAGE_TYPES_LABEL,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_LABEL,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_LABEL,
} from "@/lib/document-types";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { INFECTED, scanNow } from "@/server/scanning";

export type DocumentKind = (typeof documents.$inferSelect)["kind"];

export { ALLOWED_DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, MAX_DOCUMENT_LABEL };
const UPLOADS_PER_HOUR = 10;
const IMAGE_UPLOADS_PER_HOUR = 20;

/** Kinds that hold public profile images rather than private verification evidence. */
export const IMAGE_KINDS = ["avatar", "profile_photo"] as const satisfies readonly DocumentKind[];
export function isImageKind(kind: DocumentKind): kind is (typeof IMAGE_KINDS)[number] {
  return (IMAGE_KINDS as readonly string[]).includes(kind);
}

type UploadRules = { types: readonly string[]; typesLabel: string; maxBytes: number; maxLabel: string; rateKey: string; perHour: number; noun: string };

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const FRAME_MAX_BYTES = 2 * 1024 * 1024;

function rulesFor(kind: DocumentKind): UploadRules {
  // Liveness frames are private evidence, but they must be real still images and small.
  if (kind === "verification_frame") return { types: ALLOWED_IMAGE_TYPES, typesLabel: IMAGE_TYPES_LABEL, maxBytes: FRAME_MAX_BYTES, maxLabel: "2 MB", rateKey: "frame:upload", perHour: 40, noun: "camera frame" };
  return isImageKind(kind)
    ? { types: ALLOWED_IMAGE_TYPES, typesLabel: IMAGE_TYPES_LABEL, maxBytes: MAX_IMAGE_BYTES, maxLabel: MAX_IMAGE_LABEL, rateKey: "image:upload", perHour: IMAGE_UPLOADS_PER_HOUR, noun: "photo" }
    : { types: ALLOWED_DOCUMENT_TYPES, typesLabel: DOCUMENT_TYPES_LABEL, maxBytes: MAX_DOCUMENT_BYTES, maxLabel: MAX_DOCUMENT_LABEL, rateKey: "document:upload", perHour: UPLOADS_PER_HOUR, noun: "document" };
}

/**
 * Images are served publicly with the content type the browser declared, so the bytes
 * must really be that kind of image (not HTML or script renamed to .png).
 */
export function imageBytesMatchType(bytes: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/webp") return bytes.length > 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
  return false;
}

/** Prefix that marks `identity_document_ref` / `document_ref` as pointing at a `documents` row. */
export const DOCUMENT_REF_PREFIX = "doc:";

/** Metadata safe to hand to a page or an action. Never carries the storage key or blob URL. */
export type DocumentMeta = {
  id: string;
  ownerId: string;
  kind: DocumentKind;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string | null;
  createdAt: Date;
};

const metaColumns = {
  id: documents.id,
  ownerId: documents.ownerId,
  kind: documents.kind,
  originalName: documents.originalName,
  contentType: documents.contentType,
  sizeBytes: documents.sizeBytes,
  checksumSha256: documents.checksumSha256,
  createdAt: documents.createdAt,
} as const;

export type Viewer = { id: string; adminRole?: AdminRole | null; permissions?: Set<Permission> };

/* ------------------------------------------------------------------ */
/* Reference helpers (legacy free text vs uploaded file)               */
/* ------------------------------------------------------------------ */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ParsedDocumentRef = { kind: "document"; documentId: string } | { kind: "text"; text: string } | null;

/** Build the value stored in `identity_document_ref` / `document_ref` for an upload. */
export function documentRefFor(documentId: string): string {
  return `${DOCUMENT_REF_PREFIX}${documentId}`;
}

/**
 * Read a stored reference. `doc:<uuid>` means a real upload; anything else is a legacy
 * free-text value the tutor typed before uploads existed, and still has to render.
 */
export function parseDocumentRef(ref: string | null | undefined): ParsedDocumentRef {
  const value = ref?.trim();
  if (!value) return null;
  if (value.toLowerCase().startsWith(DOCUMENT_REF_PREFIX)) {
    const id = value.slice(DOCUMENT_REF_PREFIX.length).trim();
    if (UUID_RE.test(id)) return { kind: "document", documentId: id.toLowerCase() };
  }
  return { kind: "text", text: value };
}

/* ------------------------------------------------------------------ */
/* Upload                                                              */
/* ------------------------------------------------------------------ */

function normaliseContentType(type: string | undefined | null): string {
  return (type ?? "").split(";")[0].trim().toLowerCase();
}

/**
 * Validate, store and record one upload. Verification documents: PDF or image up to 8 MB,
 * 10 per hour. Profile images: JPG/PNG/WebP up to 5 MB whose bytes match the type, 20 per hour.
 * Returns the row metadata — never the storage key or the blob URL.
 */
export async function uploadDocument({ ownerId, kind, file }: { ownerId: string; kind: DocumentKind; file: File }): Promise<DocumentMeta> {
  const rules = rulesFor(kind);
  const contentType = normaliseContentType(file.type);
  if (!rules.types.includes(contentType)) throw new DomainError(`That file type is not accepted. Upload a ${rules.typesLabel} file.`, "document_type");
  if (file.size <= 0) throw new DomainError(`That file is empty. Choose the ${rules.noun} again.`, "document_empty");
  if (file.size > rules.maxBytes) throw new DomainError(`That file is too large. The limit is ${rules.maxLabel}.`, "document_size");

  const allowed = await rateLimit(`${rules.rateKey}:${ownerId}`, rules.perHour, 3600);
  if (!allowed) throw new DomainError("You have uploaded too many files in the last hour. Please try again later.", "rate_limited");

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length === 0) throw new DomainError(`That file is empty. Choose the ${rules.noun} again.`, "document_empty");
  if (bytes.length > rules.maxBytes) throw new DomainError(`That file is too large. The limit is ${rules.maxLabel}.`, "document_size");
  if ((isImageKind(kind) || kind === "verification_frame") && !imageBytesMatchType(bytes, contentType)) throw new DomainError(`That file does not look like a ${rules.typesLabel} image. Choose a photo saved in one of those formats.`, "document_type");

  // Pictures of these kinds are proven to be pictures above; everything else is scanned when a scanner is connected.
  const { status: scanStatus } = isImageKind(kind) || kind === "verification_frame" ? { status: "off" as const } : await scanNow(bytes, EXT[contentType] ?? "bin");
  if (scanStatus === "infected") throw new DomainError(INFECTED, "document_infected");

  const originalName = sanitiseFileName(file.name || rules.noun);
  const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
  const stored = await putDocument({ key: buildStorageKey(originalName), bytes, contentType });

  try {
    const [row] = await db
      .insert(documents)
      .values({ ownerId, kind, storageKey: stored.storageKey, downloadUrl: stored.downloadUrl, originalName, contentType, sizeBytes: bytes.length, checksumSha256, scanStatus })
      .returning(metaColumns);
    return row;
  } catch (e) {
    await deleteDocument(stored.storageKey, stored.downloadUrl).catch(() => {});
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Read                                                                */
/* ------------------------------------------------------------------ */

/** A chat attachment is visible to both people in the conversation it was sent in. */
async function isChatParticipantFor(documentId: string, userId: string): Promise<boolean> {
  const r = await db.execute(sql`select 1 from messages m join conversations c on c.id = m.conversation_id where m.attachment_doc_id = ${documentId} and (c.tutor_id = ${userId} or c.client_id = ${userId}) limit 1`);
  return r.rows.length > 0;
}

function canReview(viewer: Viewer): boolean {
  return (viewer.permissions ?? effectivePermissions(viewer.adminRole)).has("documents.view");
}

async function loadRow(documentId: string) {
  if (!UUID_RE.test(documentId)) return null;
  const row = await db.query.documents.findFirst({ where: and(eq(documents.id, documentId), isNull(documents.deletedAt)) });
  return row ?? null;
}

function toMeta(row: typeof documents.$inferSelect): DocumentMeta {
  return {
    id: row.id,
    ownerId: row.ownerId,
    kind: row.kind,
    originalName: row.originalName,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    checksumSha256: row.checksumSha256,
    createdAt: row.createdAt,
  };
}

/**
 * Authorisation for every read path: the owner, or a super/moderator admin. Finance
 * admins are refused — they have no business with identity or qualification evidence.
 */
export async function getDocumentForViewer(documentId: string, viewer: Viewer): Promise<DocumentMeta> {
  const row = await loadRow(documentId);
  if (!row) throw new DomainError("Document not found.", "not_found");
  if (row.ownerId !== viewer.id && !canReview(viewer)) throw new AuthError("You cannot view this document.");
  return toMeta(row);
}

/**
 * Same authorisation as `getDocumentForViewer`, plus the bytes. Only `/api/documents/[id]`
 * should call this: it is the one place a blob URL is dereferenced, and it is never returned.
 * An admin reading someone else's document is audited — that is the access a regulator asks about.
 */
export async function openDocumentForViewer(documentId: string, viewer: Viewer): Promise<{ meta: DocumentMeta; bytes: Buffer; contentType: string }> {
  const row = await loadRow(documentId);
  if (!row) throw new DomainError("Document not found.", "not_found");
  const isOwner = row.ownerId === viewer.id;
  const chatPeer = !isOwner && row.kind === "chat_attachment" && (await isChatParticipantFor(documentId, viewer.id));
  if (!isOwner && !chatPeer && !canReview(viewer)) throw new AuthError("You cannot view this document.");

  if (chatPeer && row.scanStatus === "waiting") throw new DomainError("This file is still being checked for viruses. Try again in a few minutes.", "document_scanning");

  const fetched = await getDocument(row.storageKey, row.downloadUrl);
  if (!isOwner && !chatPeer) {
    await audit({
      actorId: viewer.id,
      actorRole: viewer.adminRole ?? null,
      action: "admin.document.viewed",
      targetType: "document",
      targetId: row.id,
      after: { ownerId: row.ownerId, kind: row.kind, originalName: row.originalName },
    });
  }
  return { meta: toMeta(row), bytes: fetched.bytes, contentType: row.contentType };
}

/** Live documents for one owner, newest first. Metadata only. */
export async function listDocuments(ownerId: string, kind?: DocumentKind): Promise<DocumentMeta[]> {
  const where = kind ? and(eq(documents.ownerId, ownerId), eq(documents.kind, kind), isNull(documents.deletedAt)) : and(eq(documents.ownerId, ownerId), isNull(documents.deletedAt));
  return asMember(ownerId, (tx) => tx.select(metaColumns).from(documents).where(where).orderBy(desc(documents.createdAt)));
}

/* ------------------------------------------------------------------ */
/* Delete                                                              */
/* ------------------------------------------------------------------ */

/**
 * Mark one document deleted inside a caller's transaction and hand back what the caller
 * needs to remove the object from storage *after* the transaction commits.
 */
export async function markDocumentDeleted(documentId: string, tx?: Tx): Promise<{ id: string; storageKey: string; downloadUrl: string | null } | null> {
  const exec = tx ?? db;
  if (!UUID_RE.test(documentId)) return null;
  const [row] = await exec
    .update(documents)
    .set({ deletedAt: new Date() })
    .where(and(eq(documents.id, documentId), isNull(documents.deletedAt)))
    .returning({ id: documents.id, storageKey: documents.storageKey, downloadUrl: documents.downloadUrl });
  return row ?? null;
}

/** Owner or super admin: soft-delete the row, remove the object from storage, audit it. */
export async function softDeleteDocument(documentId: string, actor: Viewer): Promise<DocumentMeta> {
  const row = await loadRow(documentId);
  if (!row) throw new DomainError("Document not found.", "not_found");
  const isOwner = row.ownerId === actor.id;
  if (!isOwner && actor.adminRole !== "super") throw new AuthError("You cannot delete this document.");

  const removed = await db.transaction(async (tx) => {
    const marked = await markDocumentDeleted(documentId, tx);
    if (!marked) throw new DomainError("Document not found.", "not_found");
    await audit(
      {
        actorId: actor.id,
        actorRole: isOwner ? null : actor.adminRole ?? null,
        action: "document.deleted",
        targetType: "document",
        targetId: row.id,
        before: { ownerId: row.ownerId, kind: row.kind, originalName: row.originalName },
      },
      tx,
    );
    return marked;
  });
  await deleteDocument(removed.storageKey, removed.downloadUrl).catch((e) => console.error("blob delete failed", e));
  return toMeta(row);
}

/**
 * Remove a document that was just uploaded but whose owning transaction failed, so a
 * rejected submission does not leave an orphan object behind. Row and object both go.
 */
export async function discardDocument(documentId: string): Promise<void> {
  if (!UUID_RE.test(documentId)) return;
  const [row] = await db.delete(documents).where(eq(documents.id, documentId)).returning({ storageKey: documents.storageKey, downloadUrl: documents.downloadUrl });
  if (row) await deleteDocument(row.storageKey, row.downloadUrl).catch((e) => console.error("blob delete failed", e));
}
