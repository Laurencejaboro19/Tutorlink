import "server-only";
import { and, eq, isNotNull, lte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { documents, users, verificationRequests } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getDocument } from "@/lib/blob";
import { decryptSecret } from "@/lib/crypto";
import { getSettings } from "@/lib/settings";
import { syncVerification } from "@/server/access";
import * as dojah from "@/server/providers/dojah";
import * as rekognition from "@/server/providers/rekognition";
import { activeProvider, ServiceError } from "@/server/services";
import { recordIdentityPass } from "@/server/verification";

/**
 * Automatic identity checks, run after somebody submits. They only ever do one of two things:
 * accept the identity step when every check passes, or hand the case to a person with the
 * results. They never reject anybody, and they never give final approval.
 *
 * What a clean pass needs: a live person, a face that matches both the ID photo and the national
 * record, and a NIN whose name is the account's name. Any other document has no record to check
 * against here, so its results only inform the reviewer.
 */
export type Check = { by: string; passed: boolean; score: number | null; note?: string };
export type AutoChecks = { live?: Check; document?: Check; record?: Check & { name: "same" | "partly" | "different" }; problems: string[]; at: string };

const MAX_TRIES = 3;

const words = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z\s-]/g, "").split(/[\s-]+/).filter((w) => w.length > 1);
/** First name and surname on the record must both be in the account name, in any order. */
export function compareNames(account: string, record: string[]): "same" | "partly" | "different" {
  const mine = new Set(words(account));
  const theirs = [...new Set(record.flatMap(words))];
  const hits = theirs.filter((w) => mine.has(w)).length;
  const first = words(record[0] ?? "").some((w) => mine.has(w));
  const last = words(record.at(-1) ?? "").some((w) => mine.has(w));
  return record.length > 1 && first && last && hits >= 2 ? "same" : hits ? "partly" : "different";
}

/** Which checks could run right now. Null when everything is off, and the case goes straight to a person. */
export async function automaticChecks(): Promise<{ identity: string | null; liveness: string | null } | null> {
  const [identity, liveness] = await Promise.all([activeProvider("identity"), activeProvider("liveness")]);
  return identity || liveness ? { identity, liveness } : null;
}

async function picture(id: string | null): Promise<{ bytes: Buffer; type: string } | null> {
  if (!id) return null;
  const row = await db.query.documents.findFirst({ where: eq(documents.id, id) });
  if (!row || row.deletedAt) return null;
  return { bytes: (await getDocument(row.storageKey, row.downloadUrl)).bytes, type: row.contentType };
}

/** Runs the checks for one case. Safe to call twice: the case is claimed first. */
export async function runIdentityChecks(id: string): Promise<"accepted" | "review" | "later" | "skipped"> {
  const [req] = await db
    .update(verificationRequests)
    .set({ checkAttempts: sql`${verificationRequests.checkAttempts} + 1`, checkDueAt: new Date(Date.now() + 10 * 60_000) })
    .where(and(eq(verificationRequests.id, id), eq(verificationRequests.status, "processing"), lte(verificationRequests.checkDueAt, new Date())))
    .returning();
  if (!req) return "skipped";
  const on = await automaticChecks();
  const s = await getSettings(["identity.liveness_min", "identity.face_min", "identity.auto_accept"]);
  const earlier = (req.providerResult ?? {}) as Partial<AutoChecks>;
  const out: AutoChecks = { live: earlier.live, problems: [], at: new Date().toISOString() };
  let again = false;
  const attempt = async (what: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof ServiceError)) console.error("identity check", what, e instanceof Error ? e.message : e);
      if (!(e instanceof ServiceError) || e.retry) again = true;
      out.problems.push(`${what} could not run: ${e instanceof ServiceError ? e.message : "something went wrong on our side."}`);
    }
  };
  const [u] = await db.select({ name: users.fullName }).from(users).where(eq(users.id, req.userId));
  const [selfie, doc] = await Promise.all([picture(req.frameDocIds[0] ?? null), picture(req.documentDocId)]).catch(() => [null, null] as const);
  if (selfie) {
    if (!out.live && on?.liveness === "dojah")
      await attempt("The live-person check", async () => {
        const r = await dojah.liveness(selfie.bytes);
        out.live = { by: "Dojah", passed: r.live && (r.score ?? 0) >= s["identity.liveness_min"], score: r.score };
      });
    if (doc?.type.startsWith("image/") && (on?.identity || on?.liveness === "aws"))
      await attempt("The match with the ID photo", async () => {
        const viaAws = on.liveness === "aws";
        const r = viaAws ? await rekognition.compareFaces(selfie.bytes, doc.bytes, s["identity.face_min"]) : await dojah.faceToDocument(selfie.bytes, doc.bytes, s["identity.face_min"]);
        out.document = { by: viaAws ? "AWS Rekognition" : "Dojah", passed: r.matched, score: r.score };
      });
    else if (doc && on?.identity) out.problems.push("The document is a PDF, so its photo was not compared.");
    if (req.documentType === "nin" && req.documentNumberEnc && on?.identity)
      await attempt("The NIN check", async () => {
        const r = await dojah.ninWithSelfie(decryptSecret(req.documentNumberEnc!), selfie.bytes, s["identity.face_min"]);
        const name = compareNames(u?.name ?? "", r.names);
        if (r.age !== null && r.age < 18) out.problems.push("The record says this person is under 18.");
        out.record = { by: "Dojah", passed: r.matched && name === "same", score: r.score, name };
      });
  } else out.problems.push("There is no camera picture to compare.");
  // Anything odd our own camera step noticed also goes to a person.
  out.problems.push(...((req.livenessEvidence as { flags?: string[] } | null)?.flags ?? []));

  if (again && req.checkAttempts < MAX_TRIES) {
    await db.update(verificationRequests).set({ providerResult: out, checkDueAt: new Date(Date.now() + req.checkAttempts * 10 * 60_000) }).where(and(eq(verificationRequests.id, id), eq(verificationRequests.status, "processing")));
    return "later";
  }
  const twin = req.documentNumberHash ? await db.$count(verificationRequests, and(eq(verificationRequests.documentNumberHash, req.documentNumberHash), ne(verificationRequests.userId, req.userId))) : 0;
  if (twin) out.problems.push("This document number was also used on another account.");
  const pass = !!(out.live?.passed && out.document?.passed && out.record?.passed && !out.problems.length);
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(verificationRequests).where(eq(verificationRequests.id, id)).for("update");
    if (!row || row.status !== "processing") return "skipped" as const; // a person decided meanwhile
    const score = out.document?.score ?? out.record?.score ?? null;
    const matched = out.document || out.record ? (out.document?.passed ?? true) && (out.record ? out.record.score !== null && out.record.score >= s["identity.face_min"] : true) : null;
    await tx.update(verificationRequests).set({ status: "under_review", providerResult: out, checkDueAt: null, faceMatchStatus: matched === null ? row.faceMatchStatus : matched ? "provider_match" : "provider_mismatch", faceMatchScore: score === null ? null : String(Math.min(100, score)), updatedAt: new Date() }).where(eq(verificationRequests.id, id));
    await audit({ actorId: null, action: "verification.checked", targetType: "verification", targetId: id, after: { live: out.live?.passed ?? null, document: out.document?.passed ?? null, record: out.record?.passed ?? null, problems: out.problems.length } }, tx);
    if (pass && s["identity.auto_accept"]) {
      await recordIdentityPass(tx, row);
      return "accepted" as const;
    }
    await syncVerification(tx, row.userId, { actorId: null });
    return "review" as const;
  });
}

/** Every 15 minutes: anything the first try did not finish. */
export async function retryIdentityChecks(limit = 5) {
  const due = await db.select({ id: verificationRequests.id }).from(verificationRequests).where(and(eq(verificationRequests.status, "processing"), isNotNull(verificationRequests.checkDueAt), lte(verificationRequests.checkDueAt, new Date()))).orderBy(verificationRequests.checkDueAt).limit(limit);
  const out: Record<string, number> = {};
  for (const d of due) {
    const r = await runIdentityChecks(d.id);
    out[r] = (out[r] ?? 0) + 1;
  }
  return out;
}
