import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray, isNull, lte, ne, or, gt, sql } from "drizzle-orm";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { db, type Tx } from "@/db";
import { productDownloads, productFiles, productOrders, products, users, type ScanStatus } from "@/db/schema";
import { blobConfigured, deleteDocument, getDocument, openStored, putDocument, sanitiseFileName, storedSize } from "@/lib/blob";
import { keyedHash } from "@/lib/crypto";
import { markLine, type Mark } from "@/lib/file-marks";
import { FILE_TYPES, maxFor, uploadProblem, type FileKind } from "@/lib/product-files";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { inspectPackage, packageParts } from "@/lib/web-package";
import { getSetting } from "@/lib/settings";
import { INFECTED, scanNow } from "@/server/scanning";
import { activeProvider } from "@/server/services";

/**
 * Product files. Everything lives in the private store. Files over a few megabytes go from the
 * browser straight to storage with a short-lived token for one exact path; nothing is attached
 * to a product until the server has opened the stored object itself and checked what it is.
 */
export type ProductFile = typeof productFiles.$inferSelect;
export const nextVersion = (p: { liveVersion: number }) => p.liveVersion + 1;
export const uploadPrefix = (productId: string) => `products/${productId}/`;

/** Files of one version: added by then and not yet removed. */
export const inVersion = (v: number) => and(lte(productFiles.addedIn, v), or(isNull(productFiles.removedIn), gt(productFiles.removedIn, v)));
export const listFiles = (productId: string, version: number, kinds: FileKind[] = ["main", "preview", "rights"], exec: Tx | typeof db = db): Promise<ProductFile[]> =>
  exec.select().from(productFiles).where(and(eq(productFiles.productId, productId), inArray(productFiles.kind, kinds), inVersion(version))).orderBy(asc(productFiles.sortOrder), asc(productFiles.createdAt));

/* ------------------------------------------------------------------ */
/* Checking an upload                                                  */
/* ------------------------------------------------------------------ */

const starts = (b: Buffer, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OFFICE: Record<string, string> = { docx: "word/", pptx: "ppt/", xlsx: "xl/" };

export function bytesMatch(b: Buffer, type: string): boolean {
  const ext = FILE_TYPES[type]?.ext;
  if (ext === "pdf") return b.subarray(0, 1024).includes("%PDF-");
  if (ext === "docx" || ext === "pptx" || ext === "xlsx") return starts(b, ZIP) && b.includes(OFFICE[ext]) && b.includes("[Content_Types].xml");
  if (ext === "zip") return starts(b, ZIP);
  if (ext === "epub") return starts(b, ZIP) && b.subarray(0, 100).includes("application/epub+zip");
  if (ext === "mp4") return b.subarray(4, 8).toString("latin1") === "ftyp";
  if (ext === "webm") return starts(b, [0x1a, 0x45, 0xdf, 0xa3]);
  if (ext === "mp3") return b.subarray(0, 3).toString("latin1") === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
  if (ext === "png") return starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (ext === "jpg") return starts(b, [0xff, 0xd8, 0xff]);
  return false;
}

/** Refuses files that can run something, and returns notes for the reviewer about anything unusual. */
export async function inspectDocument(b: Buffer, type: string): Promise<{ pages: number | null; warnings: string[] }> {
  const warnings: string[] = [];
  if (type !== "application/pdf") {
    if (b.includes("vbaProject.bin")) throw new DomainError("This file has macros in it. Save it without macros and upload it again.");
    // A small file that unpacks to something enormous would stop the server when it adds the buyer's name.
    if (packageParts(b).reduce((n, p) => n + p.size, 0) > 400 * 1024 * 1024) throw new DomainError("This file is too big once it is opened. Make its pictures smaller and upload it again.");
    if (b.includes("oleObject")) warnings.push("Has an embedded object");
    return { pages: null, warnings };
  }
  let doc: PDFDocument;
  let pages: number;
  try {
    doc = await PDFDocument.load(b, { updateMetadata: false });
    pages = doc.getPageCount();
  } catch (e) {
    throw new DomainError(/encrypt/i.test(e instanceof Error ? e.message : "") ? "This PDF is locked. Remove the password or restrictions and upload it again." : "This PDF is damaged and cannot be opened.");
  }
  // Look inside compressed objects too, not only at the raw bytes.
  let text = b.toString("latin1");
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (text.length < 80_000_000) text += ` ${o.constructor.name === "PDFRawStream" ? "" : o.toString()}`;
  if (/\/Launch\b/.test(text) || /\/S\s*\/JavaScript\b|\/JS\s*[(<]/.test(text)) throw new DomainError("This PDF can run programs or scripts. Export it again as a plain PDF and upload that.");
  if (/\/EmbeddedFiles?\b/.test(text)) warnings.push("Has other files attached inside");
  if (/\/URI\s*\(/.test(text)) warnings.push("Has web links");
  if (/\/AcroForm\b/.test(text)) warnings.push("Has form fields");
  return { pages, warnings };
}

/** Local development and tests: the file goes through the server. In production it goes straight to storage. */
export async function storeLocally(productId: string, name: string, type: string, bytes: Buffer) {
  if (blobConfigured()) throw new DomainError("Upload straight to storage.");
  return putDocument({ key: `${uploadPrefix(productId)}${crypto.randomUUID()}-${sanitiseFileName(name)}`, bytes, contentType: type });
}

export async function attachUpload(input: { product: Pick<typeof products.$inferSelect, "id" | "liveVersion">; userId: string; kind: FileKind; title: string; type: string; pathname: string; url: string | null }): Promise<ProductFile> {
  const { product, kind, type, pathname, url } = input;
  if (!pathname.startsWith(uploadPrefix(product.id)) || pathname.includes("..")) throw new DomainError("That upload does not belong to this product.");
  if (url) {
    const u = new URL(url);
    if (u.protocol !== "https:" || !u.hostname.endsWith(".blob.vercel-storage.com") || decodeURIComponent(u.pathname).slice(1) !== pathname) throw new DomainError("That upload does not belong to this product.");
  }
  if (await db.query.productFiles.findFirst({ where: eq(productFiles.storageKey, pathname), columns: { id: true } })) throw new DomainError("This file is already attached.");
  const drop = async (message: string): Promise<never> => {
    await deleteDocument(pathname, url).catch(() => undefined);
    throw new DomainError(message);
  };
  const size = await storedSize(pathname, url).catch(() => 0);
  if (!size) throw new DomainError("The upload did not finish. Please try again.");
  const problem = uploadProblem(kind, type, size);
  if (problem) return drop(problem);
  let pages: number | null = null;
  let warnings: string[] = [];
  let sha: string | null = null;
  let scan: ScanStatus = "off";
  if (FILE_TYPES[type].group === "media") {
    const { stream } = await openStored(pathname, url, "bytes=0-4095");
    if (!bytesMatch(Buffer.from(await new Response(stream).arrayBuffer()), type)) return drop("That file is not really the kind of file its name says.");
    // Videos can be long, so a small one is scanned by the next timed run rather than while the seller waits.
    if (await activeProvider("scan")) scan = size > (await getSetting("scan.max_mb")) * 1024 * 1024 ? "too_big" : "waiting";
  } else {
    const { bytes } = await getDocument(pathname, url);
    if (!bytesMatch(bytes, type)) return drop("That file is not really the kind of file its name says.");
    try {
      if (FILE_TYPES[type].group === "doc") ({ pages, warnings } = await inspectDocument(bytes, type));
      if (FILE_TYPES[type].group === "web") ({ warnings } = inspectPackage(bytes));
    } catch (e) {
      return drop(e instanceof DomainError ? e.message : "This file could not be read.");
    }
    ({ status: scan } = await scanNow(bytes, FILE_TYPES[type].ext));
    if (scan === "infected") return drop(INFECTED);
    sha = createHash("sha256").update(bytes).digest("hex");
    if (kind === "main") {
      // The same file under somebody else's name is the plainest sign of copying.
      const [same] = await db.select({ id: productFiles.id }).from(productFiles).innerJoin(products, eq(products.id, productFiles.productId))
        .where(and(eq(productFiles.sha256, sha), eq(productFiles.kind, "main"), ne(productFiles.productId, product.id), sql`coalesce(${products.sellerId}, ${products.createdBy}) <> ${input.userId}`)).limit(1);
      if (same) warnings.push("The same file is already in another seller's product");
    }
  }
  return db.transaction(async (tx) => {
    const [p] = await tx.select({ v: products.liveVersion }).from(products).where(eq(products.id, product.id)).for("update");
    const v = nextVersion({ liveVersion: p.v });
    if ((await tx.$count(productFiles, and(eq(productFiles.productId, product.id), inVersion(v)))) >= 60) throw new DomainError("A product can hold up to 60 files.");
    const [row] = await tx.insert(productFiles).values({ productId: product.id, kind, title: input.title.trim().slice(0, 160) || "File", contentType: type, sizeBytes: size, storageKey: pathname, downloadUrl: url, sha256: sha, pages, warnings, addedIn: v, scanStatus: scan, scannedAt: scan === "clean" ? new Date() : null, uploadedBy: input.userId }).returning();
    return row;
  });
}

/** Take a file out of the next version. Buyers of the current one keep it until the change is approved. */
export async function removeFile(product: { id: string; liveVersion: number }, fileId: string) {
  const [f] = await db.select().from(productFiles).where(and(eq(productFiles.id, fileId), eq(productFiles.productId, product.id)));
  if (!f) throw new DomainError("File not found.");
  if (f.addedIn > product.liveVersion) {
    await db.delete(productFiles).where(eq(productFiles.id, f.id));
    await deleteDocument(f.storageKey, f.downloadUrl).catch(() => undefined);
  } else await db.update(productFiles).set({ removedIn: nextVersion(product) }).where(eq(productFiles.id, f.id));
}

/** Forget changes that were never approved. */
export async function discardPendingFiles(product: { id: string; liveVersion: number }) {
  const rows = await db.delete(productFiles).where(and(eq(productFiles.productId, product.id), gt(productFiles.addedIn, product.liveVersion))).returning();
  await db.update(productFiles).set({ removedIn: null }).where(and(eq(productFiles.productId, product.id), gt(productFiles.removedIn, product.liveVersion)));
  for (const f of rows) await deleteDocument(f.storageKey, f.downloadUrl).catch(() => undefined);
}

export function uploadLimits(kind: FileKind, type: string) {
  return { allowedContentTypes: [type], maximumSizeInBytes: maxFor(kind, type), addRandomSuffix: true, validUntil: Date.now() + 2 * 3_600_000 };
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

/** Links are for one person, one file and a short time; sharing the address gives nobody else the file. */
const mac = (userId: string, orderId: string, fileId: string, how: string, exp: number) => keyedHash("library", `${userId}:${orderId}:${fileId}:${how}:${exp}`).slice(0, 40);
export function libraryLink(userId: string, orderId: string, fileId: string, how: "open" | "download", now = Date.now()) {
  const exp = Math.floor(now / 1000) + (how === "open" ? 4 * 3600 : 600);
  return `/api/library/${orderId}/${fileId}?how=${how}&until=${exp}&key=${mac(userId, orderId, fileId, how, exp)}`;
}
export function libraryLinkValid(userId: string, orderId: string, fileId: string, how: string, until: number, key: string, now = Date.now()) {
  if (!Number.isInteger(until) || until * 1000 < now) return false;
  const a = Buffer.from(mac(userId, orderId, fileId, how, until));
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The file a buyer may open right now, or null. Refunded orders and removed products give nothing. */
export async function ownedFile(userId: string, orderId: string, fileId: string): Promise<{ file: ProductFile; order: typeof productOrders.$inferSelect } | null> {
  const [row] = await db.select({ order: productOrders, status: products.status, live: products.liveVersion }).from(productOrders).innerJoin(products, eq(products.id, productOrders.productId))
    .where(and(eq(productOrders.id, orderId), eq(productOrders.buyerId, userId), eq(productOrders.status, "paid")));
  if (!row || row.status === "removed") return null;
  const [file] = await db.select().from(productFiles).where(and(eq(productFiles.id, fileId), eq(productFiles.productId, row.order.productId), eq(productFiles.kind, "main"), ne(productFiles.scanStatus, "infected"), inVersion(row.live)));
  return file ? { file, order: row.order } : null;
}

export async function logDownload(userId: string, orderId: string, fileId: string, how: "open" | "download") {
  if (!(await rateLimit(`library:${userId}`, 120, 3600))) throw new DomainError("That is a lot of downloads. Please try again in an hour.");
  await db.insert(productDownloads).values({ orderId, fileId, userId, how });
}

/** Stamps every page with who bought it. The mark is small, but it names the source of a shared copy. */
export async function watermarkPdf(bytes: Buffer, m: Mark): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const page of doc.getPages()) {
    const { x, y, width, height } = page.getMediaBox();
    page.drawText(markLine(m), { x: x + 24, y: y + 10, size: 7, font, color: rgb(0.35, 0.4, 0.47), opacity: 0.85 });
    const size = Math.min(26, width / 18);
    page.drawText(`${m.name} - ${m.reference}`, { x: x + width * 0.16, y: y + height * 0.3, size, font, color: rgb(0.45, 0.5, 0.58), opacity: 0.09, rotate: degrees(40) });
  }
  doc.setSubject(markLine(m));
  return doc.save({ useObjectStreams: false });
}

/** Who a copy belongs to. File formats and built-in fonts often lack Yoruba and Igbo marks, so names are written without them. */
export async function buyerMark(userId: string, reference: string): Promise<Mark> {
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { fullName: true } });
  return { name: (u?.fullName ?? "").normalize("NFD").replace(/[^\x20-\x7e]/g, "").trim().slice(0, 60) || "Buyer", reference };
}
