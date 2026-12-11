import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DomainError } from "@/lib/result";

/**
 * Private document storage with one interface and two backends, picked at runtime.
 *
 * 1. Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set (production). The store is a PRIVATE
 *    store: objects are uploaded with `access: "private"`, so a blob URL alone does not
 *    open the file; reading needs the store's read-write token, which never leaves the server.
 * 2. The local filesystem under `<project>/.uploads` when it is not (development, tests).
 *
 * Defence in depth: keys still carry a random UUID prefix and `addRandomSuffix`, the blob URL
 * is kept in `documents.download_url` (server-only, never sent to a client), and bytes are
 * served exclusively through `/api/documents/[id]`, which re-checks the viewer against the
 * database and audits every admin view of someone else's document.
 */

export type StoredDocument = { storageKey: string; downloadUrl: string | null };
export type FetchedDocument = { bytes: Buffer; contentType: string | null };

/** True when Vercel Blob is configured; false means the local-disk fallback is in use. */
export function blobConfigured(): boolean {
  return !!process.env.BLOB_READ_WRITE_TOKEN;
}

/** Where the local fallback writes. Overridable so tests do not touch the real folder. */
function localRoot(): string {
  const configured = process.env.UPLOADS_DIR;
  return configured ? path.resolve(configured) : path.join(process.cwd(), ".uploads");
}

/** Strip directories and anything that is not a safe filename character. */
export function sanitiseFileName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? "").trim();
  const cleaned = base
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+/, "")
    .replace(/-{2,}/g, "-");
  const dot = cleaned.lastIndexOf(".");
  const stem =
    (dot > 0 ? cleaned.slice(0, dot) : cleaned)
      .slice(0, 80)
      .replace(/[-.]+$/, "") || "document";
  const ext = (dot > 0 ? cleaned.slice(dot + 1) : "").slice(0, 12);
  return ext ? `${stem}.${ext}` : stem;
}

/** `<uuid>/<sanitised name>` — the random prefix is what makes the key unguessable. */
export function buildStorageKey(originalName: string): string {
  return `${randomUUID()}/${sanitiseFileName(originalName)}`;
}

function localPathFor(storageKey: string): string {
  const root = localRoot();
  const abs = path.resolve(root, storageKey);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new DomainError("Invalid storage key.", "storage_key");
  return abs;
}

export async function putDocument({ key, bytes, contentType }: { key: string; bytes: Buffer; contentType: string }): Promise<StoredDocument> {
  if (blobConfigured()) {
    const { put } = await import("@vercel/blob");
    const blob = await put(key, bytes, {
      access: "private",
      addRandomSuffix: true,
      contentType,
      token: process.env.BLOB_READ_WRITE_TOKEN,
    });
    return { storageKey: blob.pathname, downloadUrl: blob.url };
  }
  const abs = localPathFor(key);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, bytes);
  return { storageKey: key, downloadUrl: null };
}

export async function getDocument(storageKey: string, downloadUrl: string | null): Promise<FetchedDocument> {
  if (blobConfigured()) {
    const { get } = await import("@vercel/blob");
    const res = await get(downloadUrl ?? storageKey, { access: "private", token: process.env.BLOB_READ_WRITE_TOKEN }).catch(() => null);
    if (!res || res.statusCode !== 200 || !res.stream) throw new DomainError("This document could not be read from storage.", "storage_read");
    const bytes = Buffer.from(await new Response(res.stream).arrayBuffer());
    return { bytes, contentType: res.blob.contentType };
  }
  try {
    return { bytes: await readFile(localPathFor(storageKey)), contentType: null };
  } catch {
    throw new DomainError("This document could not be read from storage.", "storage_read");
  }
}

/** Remove the stored object. Safe to call when it is already gone. */
export async function deleteDocument(storageKey: string, downloadUrl?: string | null): Promise<void> {
  if (blobConfigured()) {
    const { del } = await import("@vercel/blob");
    await del(downloadUrl ?? storageKey, { token: process.env.BLOB_READ_WRITE_TOKEN });
    return;
  }
  await rm(localPathFor(storageKey), { force: true });
}
