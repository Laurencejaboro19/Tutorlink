import "server-only";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { documents, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { MAX_PROFILE_PHOTOS } from "@/lib/document-types";
import { privacyOf } from "@/lib/privacy";
import { DomainError } from "@/lib/result";
import { deleteDocument, getDocument } from "@/lib/blob";
import { discardDocument, IMAGE_KINDS, uploadDocument } from "./documents";

/**
 * Public profile images: one profile photo (`avatar`) per user, shown wherever their name
 * and avatar appear, and up to MAX_PROFILE_PHOTOS photos (`profile_photo`) a tutor adds to
 * the About section of their public profile.
 *
 * They reuse the private document store and the `documents` table, but with their own kinds.
 * `/api/images/[id]` serves ONLY these kinds, and only while the owner's account is active,
 * so identity and qualification files can never be reached through it.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The address stored in `users.avatar_url` and used in `<img src>`. Same-origin, no secrets. */
export function publicImageUrl(documentId: string): string {
  return `/api/images/${documentId}`;
}

export type ProfilePhoto = { id: string; url: string; createdAt: Date };

type Removed = { storageKey: string; downloadUrl: string | null };

async function removeStored(rows: Removed[]) {
  await Promise.all(rows.map((r) => deleteDocument(r.storageKey, r.downloadUrl).catch((e) => console.error("blob delete failed", e))));
}

/* ------------------------------------------------------------------ */
/* Profile photo (avatar)                                              */
/* ------------------------------------------------------------------ */

/** Upload a new profile photo and make it the user's avatar. The previous one is removed. */
export async function setAvatar(userId: string, file: File): Promise<{ url: string }> {
  const uploaded = await uploadDocument({ ownerId: userId, kind: "avatar", file });
  let old: Removed[];
  try {
    old = await db.transaction(async (tx) => {
      const [u] = await tx.select({ id: users.id, status: users.status, avatarUrl: users.avatarUrl }).from(users).where(eq(users.id, userId)).for("update");
      if (!u || u.status !== "active") throw new DomainError("This account cannot change its photo.");
      const previous = await tx
        .update(documents)
        .set({ deletedAt: new Date() })
        .where(and(eq(documents.ownerId, userId), eq(documents.kind, "avatar"), isNull(documents.deletedAt), ne(documents.id, uploaded.id)))
        .returning({ storageKey: documents.storageKey, downloadUrl: documents.downloadUrl });
      await tx.update(users).set({ avatarUrl: publicImageUrl(uploaded.id), updatedAt: new Date() }).where(eq(users.id, userId));
      await audit({ actorId: userId, action: "profile.photo_updated", targetType: "user", targetId: userId, before: { avatarUrl: u.avatarUrl }, after: { documentId: uploaded.id } }, tx);
      return previous;
    });
  } catch (e) {
    await discardDocument(uploaded.id);
    throw e;
  }
  await removeStored(old);
  return { url: publicImageUrl(uploaded.id) };
}

/** Remove the profile photo; the initials avatar shows again. */
export async function removeAvatar(userId: string): Promise<void> {
  const old = await db.transaction(async (tx) => {
    const [u] = await tx.select({ avatarUrl: users.avatarUrl }).from(users).where(eq(users.id, userId)).for("update");
    if (!u) throw new DomainError("User not found.");
    const previous = await tx
      .update(documents)
      .set({ deletedAt: new Date() })
      .where(and(eq(documents.ownerId, userId), eq(documents.kind, "avatar"), isNull(documents.deletedAt)))
      .returning({ storageKey: documents.storageKey, downloadUrl: documents.downloadUrl });
    if (!u.avatarUrl && previous.length === 0) throw new DomainError("You do not have a profile photo to remove.");
    await tx.update(users).set({ avatarUrl: null, updatedAt: new Date() }).where(eq(users.id, userId));
    await audit({ actorId: userId, action: "profile.photo_removed", targetType: "user", targetId: userId, before: { avatarUrl: u.avatarUrl } }, tx);
    return previous;
  });
  await removeStored(old);
}

/* ------------------------------------------------------------------ */
/* About-section photos                                                */
/* ------------------------------------------------------------------ */

export async function listProfilePhotos(userId: string): Promise<ProfilePhoto[]> {
  const rows = await db
    .select({ id: documents.id, createdAt: documents.createdAt })
    .from(documents)
    .where(and(eq(documents.ownerId, userId), eq(documents.kind, "profile_photo"), isNull(documents.deletedAt)))
    .orderBy(asc(documents.createdAt), asc(documents.id))
    .limit(MAX_PROFILE_PHOTOS);
  return rows.map((r) => ({ ...r, url: publicImageUrl(r.id) }));
}

/** Add one photo to a tutor's About section. At most MAX_PROFILE_PHOTOS live photos. */
export async function addProfilePhoto(userId: string, file: File): Promise<ProfilePhoto> {
  const existing = await listProfilePhotos(userId);
  if (existing.length >= MAX_PROFILE_PHOTOS) throw new DomainError(`You already have ${MAX_PROFILE_PHOTOS} photos. Remove one before adding another.`, "photo_limit");
  const uploaded = await uploadDocument({ ownerId: userId, kind: "profile_photo", file });
  try {
    await db.transaction(async (tx) => {
      // Lock the owner so two uploads at once cannot both slip under the limit.
      const [u] = await tx.select({ id: users.id, isTutor: users.isTutor, status: users.status }).from(users).where(eq(users.id, userId)).for("update");
      if (!u || !u.isTutor || u.status !== "active") throw new DomainError("Only active tutors can add photos to their profile.");
      const live = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.ownerId, userId), eq(documents.kind, "profile_photo"), isNull(documents.deletedAt)));
      if (live.length > MAX_PROFILE_PHOTOS) throw new DomainError(`You already have ${MAX_PROFILE_PHOTOS} photos. Remove one before adding another.`, "photo_limit");
      await audit({ actorId: userId, actorRole: "tutor", action: "profile.about_photo_added", targetType: "tutor", targetId: userId, after: { documentId: uploaded.id } }, tx);
    });
  } catch (e) {
    await discardDocument(uploaded.id);
    throw e;
  }
  return { id: uploaded.id, url: publicImageUrl(uploaded.id), createdAt: uploaded.createdAt };
}

export async function removeProfilePhoto(userId: string, documentId: string): Promise<void> {
  if (!UUID_RE.test(documentId)) throw new DomainError("Photo not found.", "not_found");
  const [row] = await db.transaction(async (tx) => {
    const removed = await tx
      .update(documents)
      .set({ deletedAt: new Date() })
      .where(and(eq(documents.id, documentId), eq(documents.ownerId, userId), eq(documents.kind, "profile_photo"), isNull(documents.deletedAt)))
      .returning({ storageKey: documents.storageKey, downloadUrl: documents.downloadUrl });
    if (removed.length === 0) throw new DomainError("Photo not found.", "not_found");
    await audit({ actorId: userId, actorRole: "tutor", action: "profile.about_photo_removed", targetType: "tutor", targetId: userId, before: { documentId } }, tx);
    return removed;
  });
  await removeStored([row]);
}

/* ------------------------------------------------------------------ */
/* Account removal and public serving                                  */
/* ------------------------------------------------------------------ */

/**
 * Mark every profile image of a user deleted inside the caller's transaction. Returns what
 * the caller should remove from storage after the transaction commits (`removeStoredImages`).
 */
export async function markProfileImagesDeleted(userId: string, tx: Tx): Promise<Removed[]> {
  return tx
    .update(documents)
    .set({ deletedAt: new Date() })
    .where(and(eq(documents.ownerId, userId), inArray(documents.kind, [...IMAGE_KINDS]), isNull(documents.deletedAt)))
    .returning({ storageKey: documents.storageKey, downloadUrl: documents.downloadUrl });
}

export async function removeStoredImages(rows: Removed[]): Promise<void> {
  await removeStored(rows);
}

/** Themselves, staff, and people they have a session or a chat with. */
async function knows(ownerId: string, viewer: { id: string; adminRole: string | null } | null) {
  if (!viewer) return false;
  if (viewer.id === ownerId || viewer.adminRole) return true;
  const { rows } = await db.execute<{ ok: boolean }>(sql`select
    exists (select 1 from bookings b where (b.student_id = ${ownerId} and b.tutor_id = ${viewer.id}) or (b.tutor_id = ${ownerId} and b.student_id = ${viewer.id}))
    or exists (select 1 from conversations c where (c.tutor_id = ${ownerId} and c.client_id = ${viewer.id}) or (c.client_id = ${ownerId} and c.tutor_id = ${viewer.id})) as ok`);
  return rows[0].ok;
}

/**
 * Bytes for `/api/images/[id]`. Only profile images, only while the owner is active and not
 * deleted. Anything else is "not found", so the route never confirms that a file exists.
 */
export async function openPublicImage(documentId: string, viewer: () => Promise<{ id: string; adminRole: string | null } | null> = async () => null): Promise<{ bytes: Buffer; contentType: string; shared: boolean } | null> {
  if (!UUID_RE.test(documentId)) return null;
  const [row] = await db
    .select({ storageKey: documents.storageKey, downloadUrl: documents.downloadUrl, contentType: documents.contentType, kind: documents.kind, owner: users.id, privacy: users.privacy })
    .from(documents)
    .innerJoin(users, eq(users.id, documents.ownerId))
    .where(and(eq(documents.id, documentId), inArray(documents.kind, [...IMAGE_KINDS]), isNull(documents.deletedAt), eq(users.status, "active"), isNull(users.deletedAt)))
    .limit(1);
  if (!row) return null;
  // Photos a tutor adds to their public page are public. The profile photo follows its owner's choice.
  const shared = row.kind !== "avatar" || privacyOf(row).photo === "everyone";
  if (!shared && !(await knows(row.owner, await viewer()))) return null;
  try {
    const fetched = await getDocument(row.storageKey, row.downloadUrl);
    return { bytes: fetched.bytes, contentType: row.contentType, shared };
  } catch {
    return null;
  }
}
