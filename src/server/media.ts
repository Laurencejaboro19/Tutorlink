import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { mediaAssets } from "@/db/schema";
import { deleteDocument, getDocument, putDocument } from "@/lib/blob";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { imageBytesMatchType } from "./documents";

/**
 * Public pictures: theme art, newsletter images and product covers. Kept apart from
 * `documents`, which is private. PNG, JPEG and WebP only: an SVG can carry scripts.
 */
export const MEDIA_MAX_BYTES = 3 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];
export type MediaPurpose = (typeof mediaAssets.$inferSelect)["purpose"];
export const mediaUrl = (id: string) => `/media/${id}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveMedia(ownerId: string, purpose: MediaPurpose, file: File, alt = ""): Promise<{ id: string; url: string }> {
  const type = file.type.split(";")[0].toLowerCase();
  if (!TYPES.includes(type)) throw new DomainError("Use a PNG, JPG or WebP picture.");
  if (file.size <= 0 || file.size > MEDIA_MAX_BYTES) throw new DomainError("The picture must be smaller than 3 MB.");
  if (!(await rateLimit(`media:${ownerId}`, 40, 3600))) throw new DomainError("That is a lot of uploads. Please try again later.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!imageBytesMatchType(bytes, type)) throw new DomainError("That file is not a real PNG, JPG or WebP picture.");
  const stored = await putDocument({ key: `media/${crypto.randomUUID()}.${type.split("/")[1]}`, bytes, contentType: type });
  const [row] = await db.insert(mediaAssets).values({ purpose, ownerId, storageKey: stored.storageKey, downloadUrl: stored.downloadUrl, contentType: type, sizeBytes: bytes.length, alt: alt.slice(0, 200) }).returning({ id: mediaAssets.id });
  return { id: row.id, url: mediaUrl(row.id) };
}

export async function openMedia(id: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!UUID.test(id)) return null;
  const row = await db.query.mediaAssets.findFirst({ where: and(eq(mediaAssets.id, id), isNull(mediaAssets.deletedAt)) });
  if (!row) return null;
  try {
    return { bytes: (await getDocument(row.storageKey, row.downloadUrl)).bytes, contentType: row.contentType };
  } catch {
    return null;
  }
}

export const listMedia = (purpose: MediaPurpose, limit = 60) =>
  db.select({ id: mediaAssets.id, alt: mediaAssets.alt, createdAt: mediaAssets.createdAt }).from(mediaAssets).where(and(eq(mediaAssets.purpose, purpose), isNull(mediaAssets.deletedAt))).orderBy(desc(mediaAssets.createdAt)).limit(limit);

export async function removeMedia(id: string) {
  const [row] = await db.update(mediaAssets).set({ deletedAt: new Date() }).where(and(eq(mediaAssets.id, id), isNull(mediaAssets.deletedAt))).returning();
  if (row) await deleteDocument(row.storageKey, row.downloadUrl).catch((e) => console.error("media delete failed", e instanceof Error ? e.message : e));
}
