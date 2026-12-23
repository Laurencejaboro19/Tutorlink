import "server-only";
import { and, asc, eq, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { documents, productFiles, products, users, type ScanStatus } from "@/db/schema";
import { audit } from "@/lib/audit";
import { deleteDocument, getDocument } from "@/lib/blob";
import { notify } from "@/lib/notify";
import { DomainError } from "@/lib/result";
import { getSetting } from "@/lib/settings";
import { scanBytes } from "@/server/providers/cloudmersive";
import { activeProvider, ServiceError } from "@/server/services";

/**
 * Virus scanning. An infected file is refused or removed. When the scanner cannot answer, the
 * file waits and is tried again every 15 minutes: until then nobody but its owner and staff can
 * open it, and it cannot go on sale. After six tries staff decide, and are told it was not scanned.
 */
const MAX_TRIES = 6;
const MB = 1024 * 1024;
export const INFECTED = "This file has a virus in it, so we did not keep it. Clean your device, then make the file again.";
export const SCAN_LABELS: Record<ScanStatus, string | null> = { off: null, clean: "Scanned: no virus found", waiting: "Waiting for its virus scan", infected: "Has a virus", too_big: "Too big to scan for viruses", failed: "Could not be scanned for viruses. Check it with care." };

/** Scan bytes in hand. "off" when no scanner is connected and switched on. */
export async function scanNow(bytes: Buffer, ext: string): Promise<{ status: ScanStatus; found: string[] }> {
  if (!(await activeProvider("scan"))) return { status: "off", found: [] };
  if (bytes.length > (await getSetting("scan.max_mb")) * MB) return { status: "too_big", found: [] };
  try {
    const r = await scanBytes(bytes, ext);
    return r.clean ? { status: "clean", found: [] } : { status: "infected", found: r.found };
  } catch (e) {
    if (e instanceof ServiceError) return { status: "waiting", found: [] };
    throw e;
  }
}

/** Nothing goes on sale while a file in it still waits for its scan. */
export async function assertScanned(tx: Tx, productId: string, version: number) {
  const n = await tx.$count(productFiles, and(eq(productFiles.productId, productId), inArray(productFiles.scanStatus, ["waiting", "infected"]), sql`${productFiles.addedIn} <= ${version} and (${productFiles.removedIn} is null or ${productFiles.removedIn} > ${version})`));
  if (n) throw new DomainError("A file here is still waiting for its virus scan. Try again in a few minutes.");
}

type Outcome = { scanned: number; infected: number; waiting: number };

/** Every 15 minutes: files that wait, then files that came in before the scanner was switched on. */
export async function scanBacklog(limit = 8): Promise<Outcome | { off: true }> {
  if (!(await activeProvider("scan"))) return { off: true };
  const max = (await getSetting("scan.max_mb")) * MB;
  const out: Outcome = { scanned: 0, infected: 0, waiting: 0 };
  // Pictures are checked byte for byte when they arrive, and camera frames are never shared.
  const skip = ["avatar", "profile_photo", "course_image", "verification_frame"] as const;
  await db.update(productFiles).set({ scanStatus: "too_big" }).where(and(inArray(productFiles.scanStatus, ["off", "waiting"]), sql`${productFiles.sizeBytes} > ${max}`));
  const files = await db.select().from(productFiles).where(inArray(productFiles.scanStatus, ["waiting", "off"])).orderBy(sql`${productFiles.scanStatus} = 'waiting' desc`, asc(productFiles.createdAt)).limit(limit);
  for (const f of files) {
    const r = await tryOne(f.storageKey, f.downloadUrl, f.scanAttempts);
    if (!r) break; // the service is down: stop asking until next time
    if (r === "infected") {
      await removeInfectedFile(f);
      out.infected++;
    } else {
      await db.update(productFiles).set({ scanStatus: r, scanAttempts: r === "waiting" ? f.scanAttempts + 1 : f.scanAttempts, scannedAt: r === "clean" ? new Date() : null }).where(eq(productFiles.id, f.id));
      out[r === "waiting" ? "waiting" : "scanned"]++;
    }
  }
  const docs = await db.select().from(documents).where(and(inArray(documents.scanStatus, ["waiting", "off"]), isNull(documents.deletedAt), notInArray(documents.kind, [...skip]), lt(documents.scanAttempts, MAX_TRIES))).orderBy(sql`${documents.scanStatus} = 'waiting' desc`, asc(documents.createdAt)).limit(limit);
  for (const d of docs) {
    const r = await tryOne(d.storageKey, d.downloadUrl, d.scanAttempts);
    if (!r) break;
    if (r === "infected") {
      await db.transaction(async (tx) => {
        await tx.update(documents).set({ scanStatus: "infected", deletedAt: new Date() }).where(eq(documents.id, d.id));
        await audit({ actorId: null, action: "file.infected", targetType: "document", targetId: d.id, after: { kind: d.kind } }, tx);
        await notify({ userId: d.ownerId, type: "file.infected", title: "A file of yours was removed", body: `${d.originalName} has a virus in it. Clean your device before you send another.`, href: "/notifications", dedupeKey: `infected:${d.id}` }, tx);
      });
      await deleteDocument(d.storageKey, d.downloadUrl).catch(() => undefined);
      out.infected++;
    } else {
      await db.update(documents).set({ scanStatus: r, scanAttempts: r === "waiting" ? d.scanAttempts + 1 : d.scanAttempts }).where(eq(documents.id, d.id));
      out[r === "waiting" ? "waiting" : "scanned"]++;
    }
  }
  return out;
}

async function tryOne(key: string, url: string | null, attempts: number): Promise<Exclude<ScanStatus, "off"> | null> {
  let bytes: Buffer;
  try {
    ({ bytes } = await getDocument(key, url));
  } catch {
    return attempts + 1 >= MAX_TRIES ? "failed" : "waiting";
  }
  const { status } = await scanNow(bytes, key.split(".").pop()?.replace(/\W/g, "").slice(0, 5) || "bin");
  if (status === "off") return null;
  return status === "waiting" && attempts + 1 >= MAX_TRIES ? "failed" : status;
}

/** A virus found later: the file goes, a product on sale is suspended, and seller and staff are told. */
async function removeInfectedFile(f: typeof productFiles.$inferSelect) {
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(products).where(eq(products.id, f.productId)).for("update");
    await tx.execute(sql`select set_config('app.staff_edit', '1', true)`);
    if (f.addedIn > p.liveVersion) await tx.delete(productFiles).where(eq(productFiles.id, f.id));
    else await tx.update(productFiles).set({ scanStatus: "infected", scannedAt: new Date() }).where(eq(productFiles.id, f.id));
    if (["published", "approved"].includes(p.status) && f.addedIn <= p.liveVersion && !f.removedIn) await tx.update(products).set({ status: "suspended", reviewNote: `A virus was found in ${f.title}.`, updatedAt: new Date() }).where(eq(products.id, p.id));
    await audit({ actorId: null, action: "file.infected", targetType: "product", targetId: p.id, after: { file: f.title } }, tx);
    await notify({ userId: f.uploadedBy, type: "file.infected", title: "A virus was found in your file", body: `${f.title} in ${p.title} was closed. Clean your device, make the file again and contact support.`, href: "/tutor/marketplace", dedupeKey: `infected:${f.id}` }, tx);
    const staff = await tx.select({ id: users.id }).from(users).where(and(inArray(users.adminRole, ["super", "content"]), eq(users.status, "active")));
    for (const s of staff) await notify({ userId: s.id, type: "admin.alert", title: "Virus found in a learning material", body: `${p.title}: ${f.title}`, href: `/admin/marketplace/${p.id}`, dedupeKey: `infected:${f.id}:${s.id}` }, tx);
  });
  if (f.scanStatus !== "infected") await deleteDocument(f.storageKey, f.downloadUrl).catch(() => undefined);
}
