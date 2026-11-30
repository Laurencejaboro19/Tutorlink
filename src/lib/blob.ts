import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DomainError } from "@/lib/result";

/**
 * Private document storage with one interface and two backends, picked at runtime.
 *
 * 1. Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set (production).
 * 2. The local filesystem under `<project>/.uploads` when it is not (development, tests).
 *
 * SECURITY TRADE-OFF (Vercel Blob): Vercel Blob has no private access mode — every blob
 * is readable by anyone who knows its URL. We therefore (a) upload under a random key
 * with `addRandomSuffix: true`, so the URL is unguessable, (b) keep the blob URL in
 * `documents.download_url`, which is server-only and is NEVER sent to a client, and
 * (c) serve the bytes exclusively through `/api/documents/[id]`, which re-checks the
 * viewer against the database and fetches from the blob URL server-side. Nothing in the
 * HTML, in an action result or in a page prop may contain the blob URL: an identity
 * document that leaks its URL once is public forever, because the URL cannot be revoked
 * without deleting the object.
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
      access: "public", // the only mode Vercel Blob has — see the note at the top of this file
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
    if (!downloadUrl) throw new DomainError("This document is missing its storage URL.", "storage_missing");
    const res = await fetch(downloadUrl, { cache: "no-store" });
    if (!res.ok) throw new DomainError("This document could not be read from storage.", "storage_read");
    return { bytes: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get("content-type") };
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
