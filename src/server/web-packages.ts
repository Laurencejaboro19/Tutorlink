import "server-only";
import { timingSafeEqual } from "node:crypto";
import { getDocument } from "@/lib/blob";
import { keyedHash } from "@/lib/crypto";
import { loadAdminPermissions } from "@/lib/auth";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ownedFile, type ProductFile } from "./product-files";
import { openableFile } from "./products";

/**
 * Running an interactive package. The frame it runs in is cut off from our site, so it carries no
 * session. Each address holds a pass instead: for one person, one file and two hours. The pass is
 * checked against the purchase again on every request.
 */
const mac = (scope: string, fileId: string, userId: string, exp: number) => keyedHash("package", `${scope}:${fileId}:${userId}:${exp}`).slice(0, 40);
export const REVIEW = "review";

export function packagePass(scope: string, fileId: string, userId: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + 2 * 3600;
  return [scope, fileId, userId, exp, mac(scope, fileId, userId, exp)].join("~");
}

/** The package behind a pass, or null when it has run out or the person may no longer open it. */
export async function packageForPass(pass: string, now = Date.now()): Promise<{ file: ProductFile; userId: string; reference: string } | null> {
  const [scope, fileId, userId, exp, key, extra] = pass.split("~");
  if (!key || extra || !Number.isInteger(Number(exp)) || Number(exp) * 1000 < now) return null;
  const a = Buffer.from(mac(scope, fileId, userId, Number(exp))), b = Buffer.from(key);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return packageFor(scope, fileId, userId);
}

const UUID = /^[0-9a-f-]{36}$/i;
export async function packageFor(scope: string, fileId: string, userId: string) {
  if (!UUID.test(fileId) || !(scope === REVIEW || UUID.test(scope))) return null;
  if (scope !== REVIEW) {
    const own = await ownedFile(userId, scope, fileId);
    return own?.file.contentType === "application/zip" ? { file: own.file, userId, reference: own.order.reference } : null;
  }
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, adminRole: true, status: true } });
  if (!u || u.status !== "active") return null;
  const f = await openableFile(fileId, { id: u.id, adminRole: u.adminRole, permissions: u.adminRole ? await loadAdminPermissions(u.id, u.adminRole) : undefined });
  return f?.contentType === "application/zip" ? { file: f, userId, reference: "review copy" } : null;
}

/** The last few packages stay in memory, because one page asks for many parts within seconds. */
const recent = new Map<string, Buffer>();
export async function packageBytes(f: ProductFile): Promise<Buffer> {
  const hit = recent.get(f.id);
  if (hit) return hit;
  const { bytes } = await getDocument(f.storageKey, f.downloadUrl);
  recent.set(f.id, bytes);
  if (recent.size > 3) recent.delete(recent.keys().next().value!);
  return bytes;
}
