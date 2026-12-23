import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";

const flw = vi.hoisted(() => ({ initiateTransfer: vi.fn(), fetchTransfer: vi.fn(), findTransfer: vi.fn(), resolveAccount: vi.fn(), flutterwaveConfigured: vi.fn(() => false), payoutsEnabled: vi.fn(() => false) }));
vi.mock("@/server/flutterwave", async (orig) => ({ ...(await orig<typeof import("@/server/flutterwave")>()), ...flw }));
const aws = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@aws-sdk/client-rekognition", () => {
  const cmd = (name: string) => class { constructor(public input: unknown) {} name = name; };
  return { RekognitionClient: class { send = aws.send; }, CreateFaceLivenessSessionCommand: cmd("create"), GetFaceLivenessSessionResultsCommand: cmd("results"), CompareFacesCommand: cmd("compare") };
});
vi.mock("@aws-sdk/client-sts", () => ({ STSClient: class { send = async (c: { input: { Policy: string } }) => (expect(c.input.Policy).toContain("rekognition:StartFaceLivenessSession"), { Credentials: { AccessKeyId: "A", SecretAccessKey: "B", SessionToken: "C", Expiration: new Date() } }); }, GetFederationTokenCommand: class { constructor(public input: unknown) {} } }));

import { db } from "@/db";
import * as schema from "@/db/schema";
import { clearSettingsCache, setSetting } from "@/lib/settings";
import { compareNames, retryIdentityChecks, runIdentityChecks, type AutoChecks } from "@/server/identity-checks";
import { uploadDocument } from "@/server/documents";
import { FlutterwaveError } from "@/server/flutterwave";
import { postLedger } from "@/server/ledger";
import { recordDelivered, recordProviderEvent } from "@/server/newsletter";
import { approvePayout, executePayout, payByHand, payoutAccount, reconcilePayouts, requestPayout, saveBankAccount } from "@/server/payouts";
import { confirmPhoneCode, sendPhoneCode } from "@/server/phone-codes";
import { attachUpload, storeLocally } from "@/server/product-files";
import { createProduct, decideProduct, submitProduct } from "@/server/products";
import { scanBacklog } from "@/server/scanning";
import { activeProvider, serviceStates } from "@/server/services";
import { startIdentityCheck, submitIdentityCheck } from "@/server/verification";
import { createUser, givePlan, truncateAll } from "./setup";

/** Every call to the outside goes through this stand-in. Anything not expected here fails the test. */
type Reply = { status?: number; body?: unknown };
let calls: { url: string; init: RequestInit; json: Record<string, unknown> }[] = [];
let answer: (url: string, json: Record<string, unknown>, init: RequestInit) => Reply = () => ({ status: 500 });
const env = (o: Record<string, string>) => Object.entries(o).forEach(([k, v]) => vi.stubEnv(k, v));
const TERMII = { TERMII_API_KEY: "k", TERMII_SENDER_ID: "TutorLink", TERMII_BASE_URL: "https://v3.api.termii.com" };
const DOJAH = { DOJAH_APP_ID: "app", DOJAH_SECRET_KEY: "secret" };
const on = async (...keys: ("sms" | "identity" | "liveness" | "scan")[]) => {
  for (const k of keys) await setSetting(`service.${k}_on`, true, null);
};

beforeEach(async () => {
  await truncateAll();
  await db.delete(schema.platformSettings).where(and(eq(schema.platformSettings.updatedBy, null as never)));
  for (const k of ["sms", "identity", "liveness", "scan"]) await db.delete(schema.platformSettings).where(eq(schema.platformSettings.key, `service.${k}_on`));
  clearSettingsCache();
  calls = [];
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit = {}) => {
    const json = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ url: String(url), init, json });
    const r = answer(String(url), json, init);
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  });
  Object.values(flw).forEach((f) => f.mockReset());
  flw.flutterwaveConfigured.mockReturnValue(false);
  flw.payoutsEnabled.mockReturnValue(false);
  aws.send.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("outside services", () => {
  it("are off without keys, off until switched on, and practice keys never reach members", async () => {
    expect((await serviceStates()).filter((s) => s.key !== "payouts" && s.key !== "email").every((s) => s.state === "no_keys")).toBe(true);
    env(DOJAH);
    expect(await activeProvider("identity")).toBeNull();
    expect((await serviceStates()).find((s) => s.key === "identity")?.state).toBe("ready");
    await on("identity");
    expect(await activeProvider("identity")).toBe("dojah");
    vi.stubEnv("DOJAH_ENV", "sandbox");
    expect(await activeProvider("identity")).toBeNull();
    expect((await serviceStates()).find((s) => s.key === "identity")?.state).toBe("practice");
  });
});

describe("text message codes", () => {
  const PHONE = "+2348031234567";
  async function person() {
    const u = await createUser({ roles: ["student"], unverified: true });
    await db.update(schema.users).set({ phone: PHONE, phoneVerifiedAt: null }).where(eq(schema.users.id, u.id));
    return u;
  }
  const sentCode = () => String(calls.at(-1)!.json.sms).slice(0, 6);
  const verifiedAt = async (id: string) => (await db.select({ at: schema.users.phoneVerifiedAt }).from(schema.users).where(eq(schema.users.id, id)))[0].at;

  it("does nothing until connected", async () => {
    const u = await person();
    await expect(sendPhoneCode(u.id)).rejects.toThrow(/not available yet/);
    expect(calls).toHaveLength(0);
  });

  it("confirms the number with the right code, once, and forgets it when the number changes", async () => {
    env(TERMII);
    await on("sms");
    answer = () => ({ body: { code: "ok" } });
    const u = await person();
    await sendPhoneCode(u.id);
    expect(calls[0].url).toBe("https://v3.api.termii.com/api/sms/send");
    expect(calls[0].json).toMatchObject({ to: "2348031234567", from: "TutorLink", channel: "dnd", type: "plain" });
    const code = sentCode();
    const [row] = await db.select().from(schema.phoneCodes);
    expect(JSON.stringify(row)).not.toContain(code);
    await expect(sendPhoneCode(u.id)).rejects.toThrow(/Wait a minute/);
    await expect(confirmPhoneCode(u.id, code === "999999" ? "999998" : "999999")).rejects.toThrow(/not the code/);
    expect(await verifiedAt(u.id)).toBeNull();
    await confirmPhoneCode(u.id, `${code.slice(0, 3)} ${code.slice(3)}`);
    expect(await verifiedAt(u.id)).not.toBeNull();
    // The database itself clears the confirmation when the number changes.
    await db.update(schema.users).set({ phone: "+2348031234568" }).where(eq(schema.users.id, u.id));
    expect(await verifiedAt(u.id)).toBeNull();
    await expect(confirmPhoneCode(u.id, code)).rejects.toThrow(/run out/);
  });

  it("stops after five wrong codes, and one person's code is no use to another", async () => {
    env(TERMII);
    await on("sms");
    answer = () => ({ body: { code: "ok" } });
    const a = await person(), b = await person();
    await sendPhoneCode(a.id);
    const code = sentCode();
    await expect(confirmPhoneCode(b.id, code)).rejects.toThrow(/run out/);
    const wrong = code === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) await expect(confirmPhoneCode(a.id, wrong)).rejects.toThrow(/not the code/);
    await expect(confirmPhoneCode(a.id, code)).rejects.toThrow(/run out/);
  });

  it("stops at the daily limit and says so when the service fails, without repeating its words", async () => {
    env(TERMII);
    await on("sms");
    const u = await person();
    answer = () => ({ status: 402, body: { message: `No money for ${PHONE}` } });
    await expect(sendPhoneCode(u.id)).rejects.toThrow(/could not send/);
    const [log] = await db.select().from(schema.serviceCalls);
    expect(log).toMatchObject({ service: "sms", ok: false, note: "The account with the service has run out of money." });
    await setSetting("sms.daily_cap", 0, null);
    await db.delete(schema.rateLimits);
    await expect(sendPhoneCode(u.id)).rejects.toThrow(/cannot send more codes today/);
    await db.delete(schema.platformSettings).where(eq(schema.platformSettings.key, "sms.daily_cap"));
  });
});

describe("automatic identity checks", () => {
  const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70];
  const jpeg = () => new File([new Uint8Array(JPEG), new TextEncoder().encode(String(Math.random()))], "a.jpg", { type: "image/jpeg" });
  const evidence = (steps: string[]) => JSON.stringify({ engine: "mediapipe", steps: steps.map((step) => ({ step, ms: 900, auto: true })), faceLost: 0, multipleFaces: 0, depthSignal: 0.6 });
  const good = (url: string): Reply =>
    url.endsWith("/ml/liveness") ? { body: { entity: { face: { face_detected: true, multiface_detected: false }, liveness: { liveness_check: true, liveness_probability: 98 } } } }
    : url.endsWith("/face/compare/document") ? { body: { entity: { selfie: { confidence_value: 97.5, match: true } } } }
    : url.endsWith("/kyc/nin/verify") ? { body: { entity: { firstname: "ADA", middlename: "GRACE", surname: "OBI", birthdate: "10-06-1990", selfie_verification: { confidence_value: 99.2, match: true } } } }
    : { status: 404 };

  async function submitted(name = "Ada Obi", over: { type?: "nin" | "passport"; number?: string } = {}) {
    const t = await createUser({ isTutor: true, name, unverified: true });
    await db.insert(schema.tutorProfiles).values({ userId: t.id }).onConflictDoNothing();
    const ch = await startIdentityCheck({ id: t.id, isTutor: true, isGuardian: false }, "tutor");
    await db.update(schema.verificationRequests).set({ challengeIssuedAt: new Date(Date.now() - 60_000) }).where(eq(schema.verificationRequests.id, ch.id));
    const r = await submitIdentityCheck(t.id, { requestId: ch.id, nonce: ch.nonce, documentType: over.type ?? "nin", documentNumber: over.number ?? "12345678901", documentFile: jpeg(), frames: ch.camera ? [] : ch.steps.map(jpeg), liveness: evidence(ch.steps) });
    return { t, id: ch.id, checking: r.checking };
  }
  const row = async (id: string) => (await db.query.verificationRequests.findFirst({ where: eq(schema.verificationRequests.id, id) }))!;

  it("compares names whatever their order, case and marks", () => {
    expect(compareNames("Obi, Ada", ["ADA", "GRACE", "OBI"])).toBe("same");
    expect(compareNames("Olúwaṣeun Adébáyọ̀", ["OLUWASEUN", "ADEBAYO"])).toBe("same");
    expect(compareNames("Ada Eze", ["ADA", "OBI"])).toBe("partly");
    expect(compareNames("Ben Eze", ["ADA", "OBI"])).toBe("different");
    expect(compareNames("Ada Obi", [])).toBe("different");
  });

  it("with nothing connected, a case goes straight to a person and nothing is called", async () => {
    const s = await submitted();
    expect(s.checking).toBe(false);
    expect((await row(s.id)).status).toBe("under_review");
    expect(calls).toHaveLength(0);
  });

  it("accepts the identity step when every check passes, but never the final approval", async () => {
    env(DOJAH);
    await on("identity", "liveness");
    answer = good;
    const s = await submitted();
    expect((await row(s.id)).status).toBe("processing");
    expect(await runIdentityChecks(s.id)).toBe("accepted");
    const r = await row(s.id);
    expect(r).toMatchObject({ status: "verified", livenessStatus: "passed", faceMatchStatus: "provider_match", reviewerId: null });
    expect(r.consentVersion).toContain("dojah");
    // The result keeps scores and never the number, the names or the date of birth from the record.
    expect(JSON.stringify(r.providerResult)).not.toMatch(/12345678901|GRACE|1990/);
    const { isVerified } = await import("@/server/access");
    expect(await isVerified(s.t.id, ["tutor"])).toBe(false);
    expect(await runIdentityChecks(s.id)).toBe("skipped");
    expect(calls.every((c) => (c.init.headers as Record<string, string>).AppId === "app")).toBe(true);
  });

  it.each([
    ["another name on the record", (u: string) => (u.includes("nin") ? { body: { entity: { firstname: "BEN", surname: "EZE", selfie_verification: { confidence_value: 99, match: true } } } } : good(u))],
    ["a face that does not match", (u: string) => (u.includes("compare") ? { body: { entity: { selfie: { confidence_value: 41, match: false } } } } : good(u))],
    ["a low live score", (u: string) => (u.includes("liveness") ? { body: { entity: { face: { face_detected: true }, liveness: { liveness_check: false, liveness_probability: 12 } } } } : good(u))],
    ["a record of somebody under 18", (u: string) => (u.includes("nin") ? { body: { entity: { firstname: "ADA", surname: "OBI", birthdate: `10-06-${new Date().getFullYear() - 15}`, selfie_verification: { confidence_value: 99, match: true } } } } : good(u))],
  ])("sends %s to a person and rejects nobody", async (_what, reply) => {
    env(DOJAH);
    await on("identity", "liveness");
    answer = reply as typeof answer;
    const s = await submitted();
    expect(await runIdentityChecks(s.id)).toBe("review");
    expect((await row(s.id)).status).toBe("under_review");
  });

  it("sends a number already used on another account, and any document but a NIN, to a person", async () => {
    env(DOJAH);
    await on("identity", "liveness");
    answer = good;
    const a = await submitted();
    await runIdentityChecks(a.id);
    const b = await submitted();
    expect(await runIdentityChecks(b.id)).toBe("review");
    expect(((await row(b.id)).providerResult as AutoChecks).problems.join()).toMatch(/another account/);
    const c = await submitted("Ada Obi", { type: "passport", number: "A12345678" });
    expect(await runIdentityChecks(c.id)).toBe("review");
  });

  it("tries again when the service is down, then hands over to a person", async () => {
    env(DOJAH);
    await on("identity", "liveness");
    answer = () => ({ status: 503 });
    const s = await submitted();
    const due = () => db.update(schema.verificationRequests).set({ checkDueAt: new Date(0) }).where(eq(schema.verificationRequests.id, s.id));
    expect(await runIdentityChecks(s.id)).toBe("later");
    expect(await runIdentityChecks(s.id)).toBe("skipped"); // not due yet
    await due();
    expect(await retryIdentityChecks()).toEqual({ later: 1 });
    await due();
    expect(await retryIdentityChecks()).toEqual({ review: 1 });
    const r = await row(s.id);
    expect(r.status).toBe("under_review");
    expect((r.providerResult as AutoChecks).problems.length).toBeGreaterThan(0);
  });

  describe("with the AWS camera check", () => {
    const AWS = { REKOGNITION_REGION: "eu-west-1", REKOGNITION_ACCESS_KEY_ID: "a", REKOGNITION_SECRET_ACCESS_KEY: "b" };
    const live = (score: number) => aws.send.mockImplementation(async (c: { name: string }) => (c.name === "create" ? { SessionId: "s-1" } : c.name === "results" ? { Status: "SUCCEEDED", Confidence: score, ReferenceImage: { Bytes: new Uint8Array([...JPEG, 1, 2, 3, Math.random() * 255]) } } : { FaceMatches: [{ Similarity: 98.4 }] }));

    it("reads the result on the server, keeps its picture, and a good one plus a NIN match is accepted", async () => {
      env({ ...DOJAH, ...AWS });
      await on("identity", "liveness");
      answer = good;
      live(99.1);
      const s = await submitted();
      expect((await row(s.id)).livenessMethod).toBe("aws_rekognition");
      expect((await row(s.id)).frameDocIds).toHaveLength(1);
      expect(await runIdentityChecks(s.id)).toBe("accepted");
      expect((await row(s.id)).providerResult).toMatchObject({ live: { by: "AWS Rekognition", passed: true, score: 99.1 }, document: { by: "AWS Rekognition", score: 98.4 } });
    });

    it("refuses a low score, and after two failures falls back to our own camera step and a person", async () => {
      env(AWS);
      await on("liveness");
      live(20);
      const t = await createUser({ isTutor: true, unverified: true });
      const start = () => startIdentityCheck({ id: t.id, isTutor: true, isGuardian: false }, "tutor");
      for (let i = 0; i < 2; i++) {
        const ch = await start();
        expect(ch.camera?.sessionId).toBe("s-1");
        await expect(submitIdentityCheck(t.id, { requestId: ch.id, nonce: ch.nonce, documentType: "nin", documentNumber: "12345678901", documentFile: jpeg(), frames: [] })).rejects.toThrow(/live person/);
      }
      const ch = await start();
      expect(ch.camera).toBeNull();
      expect(ch.steps).toHaveLength(4);
    });
  });
});

describe("virus scanning", () => {
  const PDF = Buffer.from("%PDF-1.4\n%%EOF");
  const file = (kind: string) => new File([new Uint8Array(PDF)], `${kind}.pdf`, { type: "application/pdf" });
  beforeEach(() => vi.stubEnv("CLOUDMERSIVE_API_KEY", "k"));

  it("refuses an infected document, keeps a clean one, and holds one the scanner could not read", async () => {
    await on("scan");
    const u = await createUser({ roles: ["student"] });
    answer = () => ({ body: { CleanResult: false, FoundViruses: [{ VirusName: "Eicar" }] } });
    await expect(uploadDocument({ ownerId: u.id, kind: "chat_attachment", file: file("a") })).rejects.toThrow(/virus/);
    expect(await db.$count(schema.documents)).toBe(0);
    answer = () => ({ body: { CleanResult: true, FoundViruses: null } });
    await uploadDocument({ ownerId: u.id, kind: "chat_attachment", file: file("b") });
    answer = () => ({ status: 429 });
    const held = await uploadDocument({ ownerId: u.id, kind: "chat_attachment", file: file("c") });
    const status = async (id: string) => (await db.select({ s: schema.documents.scanStatus }).from(schema.documents).where(eq(schema.documents.id, id)))[0].s;
    expect(await status(held.id)).toBe("waiting");
    answer = () => ({ body: { CleanResult: false } });
    expect(await scanBacklog()).toMatchObject({ infected: 1 });
    expect(await status(held.id)).toBe("infected");
    expect(await db.$count(schema.notifications, eq(schema.notifications.type, "file.infected"))).toBe(1);
  });

  it("keeps a product off sale while its file waits, and suspends it when a virus turns up later", async () => {
    const [cat] = await db.select({ id: schema.productCategories.id }).from(schema.productCategories).where(eq(schema.productCategories.scope, "marketplace")).limit(1);
    const { PDFDocument } = await import("pdf-lib");
    const seller = await createUser({ roles: ["tutor"] });
    await givePlan(seller.id, "premium_plus");
    const boss = await createUser({ adminRole: "super" });
    const actor = { id: boss.id, adminRole: "super" as const };
    const make = async () => {
      const p = await createProduct(seller.id, { title: "Physics notes", description: "Everything in the senior secondary physics course, explained in plain words.", categoryId: cat.id, subjectId: null, level: "senior_secondary", examId: null, coverAssetId: null, length: "10 pages", priceNgn: "1000" });
      const d = await PDFDocument.create();
      d.addPage();
      d.setTitle(crypto.randomUUID());
      const s = await storeLocally(p.id, "a.pdf", "application/pdf", Buffer.from(await d.save()));
      return { p, attach: () => attachUpload({ product: p, userId: seller.id, kind: "main", title: "Part 1", type: "application/pdf", pathname: s.storageKey, url: null }) };
    };
    await on("scan");
    answer = () => ({ status: 503 });
    const one = await make();
    expect((await one.attach()).scanStatus).toBe("waiting");
    await submitProduct(seller.id, one.p.id, true);
    await expect(decideProduct(actor, one.p.id, true, "")).rejects.toThrow(/virus scan/);
    answer = () => ({ body: { CleanResult: true } });
    await scanBacklog();
    await decideProduct(actor, one.p.id, true, "");
    // A file that came in before scanning was on is looked at too.
    await db.update(schema.productFiles).set({ scanStatus: "off" });
    answer = () => ({ body: { CleanResult: false } });
    expect(await scanBacklog()).toMatchObject({ infected: 1 });
    expect((await db.select().from(schema.products).where(eq(schema.products.id, one.p.id)))[0].status).toBe("suspended");
    answer = () => ({ body: { CleanResult: false } });
    await expect((await make()).attach()).rejects.toThrow(/virus/);
  });

  it("does nothing while switched off", async () => {
    const u = await createUser({ roles: ["student"] });
    await uploadDocument({ ownerId: u.id, kind: "chat_attachment", file: file("a") });
    expect(await scanBacklog()).toEqual({ off: true });
    expect(calls).toHaveLength(0);
  });
});

describe("payouts", () => {
  async function waiting(amount = "8000") {
    const tutor = await createUser({ roles: ["tutor"], name: "Ada Obi" });
    await saveBankAccount(tutor.id, { bankCode: "058", accountNumber: "0123456789", accountName: "Ada Obi" });
    await db.transaction((tx) => postLedger(tx, [{ kind: "tutor_earning", amountNgn: "10000.00", tutorId: tutor.id, idempotencyKey: `t:${tutor.id}`, memo: "test", availableAt: new Date(0) } as never]));
    const p = await requestPayout(tutor.id, amount);
    return { tutor, p };
  }
  const status = async (id: string) => (await db.select().from(schema.payouts).where(eq(schema.payouts.id, id)))[0];

  it("pays by hand with the bank's reference, once, and nobody handles their own", async () => {
    const { tutor, p } = await waiting();
    const fin = await createUser({ adminRole: "finance" });
    await expect(approvePayout(tutor.id, p.id)).rejects.toThrow(/yours/);
    await expect(payoutAccount(fin.id, p.id)).rejects.toThrow(/approved/);
    await approvePayout(fin.id, p.id);
    expect(await payoutAccount(fin.id, p.id)).toMatchObject({ accountNumber: "0123456789" });
    expect(await db.$count(schema.auditLogs, eq(schema.auditLogs.action, "payout.account_opened"))).toBe(1);
    await expect(payByHand(fin.id, p.id, "x")).rejects.toThrow(/reference/);
    await expect(payByHand(tutor.id, p.id, "GTB-0001")).rejects.toThrow(/yours/);
    await payByHand(fin.id, p.id, "GTB-0001");
    expect(await status(p.id)).toMatchObject({ status: "completed", method: "manual", manualRef: "GTB-0001" });
    await expect(payByHand(fin.id, p.id, "GTB-0002")).rejects.toThrow(/approved/);
    const two = await waiting();
    await approvePayout(fin.id, two.p.id);
    await expect(payByHand(fin.id, two.p.id, "GTB-0001")).rejects.toThrow(/already on another/);
  });

  it("asks the bank for the account name and refuses somebody else's number", async () => {
    flw.flutterwaveConfigured.mockReturnValue(true);
    const t = await createUser({ roles: ["tutor"], name: "Ada Obi" });
    flw.resolveAccount.mockResolvedValue("BEN EZE");
    await expect(saveBankAccount(t.id, { bankCode: "058", accountNumber: "0123456789", accountName: "Ada Obi" })).rejects.toThrow(/different name/);
    flw.resolveAccount.mockResolvedValue("OBI ADA GRACE");
    await saveBankAccount(t.id, { bankCode: "058", accountNumber: "0123456789", accountName: "Ada Obi" });
    const [b] = await db.select().from(schema.tutorBankAccounts);
    expect(b.accountName).toBe("OBI ADA GRACE");
    expect(b.nameCheckedAt).not.toBeNull();
    // The bank not answering never stops a tutor from saving.
    flw.resolveAccount.mockRejectedValue(new FlutterwaveError("down", 500));
    await saveBankAccount(t.id, { bankCode: "058", accountNumber: "0123456789", accountName: "Ada Obi" });
    expect((await db.select().from(schema.tutorBankAccounts))[0].nameCheckedAt).toBeNull();
  });

  it("holds a payout whose transfer got no answer, so it is never paid twice, then learns the truth", async () => {
    const fin = await createUser({ adminRole: "finance" });
    const go = async () => {
      const w = await waiting();
      await approvePayout(fin.id, w.p.id);
      flw.initiateTransfer.mockRejectedValueOnce(new TypeError("fetch failed"));
      expect((await executePayout(fin.id, w.p.id)).status).toBe("initiated");
      await expect(payByHand(fin.id, w.p.id, "GTB-9")).rejects.toThrow(/already started/);
      return w.p;
    };
    const age = (id: string, min: number) => db.update(schema.payouts).set({ updatedAt: new Date(Date.now() - min * 60_000) }).where(eq(schema.payouts.id, id));
    expect(await reconcilePayouts()).toEqual({ off: true });
    flw.payoutsEnabled.mockReturnValue(true);
    flw.flutterwaveConfigured.mockReturnValue(true);
    const went = await go();
    await age(went.id, 11);
    flw.findTransfer.mockResolvedValueOnce({ id: 5, reference: went.reference, status: "SUCCESSFUL" });
    expect(await reconcilePayouts()).toMatchObject({ settled: 1 });
    expect((await status(went.id)).status).toBe("completed");
    const never = await go();
    await age(never.id, 11);
    flw.findTransfer.mockResolvedValue(null);
    expect(await reconcilePayouts()).toMatchObject({ settled: 0, returned: 0 });
    await age(never.id, 61);
    expect(await reconcilePayouts()).toMatchObject({ returned: 1 });
    expect((await status(never.id)).status).toBe("approved");
  });
});

describe("bulk email reports", () => {
  it("records a delivery, and a bounce after it wins", async () => {
    const u = await createUser({ roles: ["student"] });
    const [c] = await db.insert(schema.newsletterCampaigns).values({ name: "n", subject: "s", blocks: [], audience: {}, createdBy: u.id } as never).returning();
    await db.insert(schema.newsletterRecipients).values({ campaignId: c.id, userId: u.id, email: u.email, status: "sent", providerId: "m1", sentAt: new Date() } as never);
    const r = async () => (await db.select().from(schema.newsletterRecipients))[0];
    await recordDelivered("m1");
    expect((await r()).deliveredAt).not.toBeNull();
    await recordProviderEvent({ type: "bounced", providerId: "m1", email: null, detail: "gone" });
    expect((await r()).status).toBe("bounced");
    await db.update(schema.newsletterRecipients).set({ deliveredAt: null });
    await recordDelivered("m1");
    expect((await r()).deliveredAt).toBeNull();
  });
});
