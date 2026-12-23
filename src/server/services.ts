import "server-only";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { serviceCalls } from "@/db/schema";
import { getSetting, type SettingKey } from "@/lib/settings";

/**
 * The outside services this platform can use. Each is OFF until two things are true: its keys
 * are in the deployment settings, and a Super Admin switched it on. Until then the feature
 * works the way it did before (a person checks, or the thing is not offered), and nothing ever
 * claims an automatic result that no service gave.
 */
export const SERVICE_KEYS = ["sms", "identity", "liveness", "scan", "email", "payouts"] as const;
export type ServiceKey = (typeof SERVICE_KEYS)[number];

type Provider = { key: string; name: string; env: readonly string[]; optional?: readonly string[]; where: string; cost: string };
type Def = { label: string; does: string; without: string; toggle?: SettingKey; providers: readonly Provider[] };

const DOJAH = { name: "Dojah", where: "dojah.io", cost: "Prepaid wallet in naira, charged per check" } as const;

export const SERVICES: Record<ServiceKey, Def> = {
  sms: {
    label: "Text message codes",
    does: "Sends a 6-digit code so people confirm their own phone number.",
    without: "Staff confirm a number by calling it.",
    toggle: "service.sms_on",
    providers: [
      { key: "termii", name: "Termii", env: ["TERMII_API_KEY", "TERMII_SENDER_ID", "TERMII_BASE_URL"], optional: ["TERMII_CHANNEL"], where: "termii.com", cost: "Prepaid, charged per message" },
      { key: "dojah", ...DOJAH, env: ["DOJAH_APP_ID", "DOJAH_SECRET_KEY", "DOJAH_SENDER_ID"], optional: ["DOJAH_ENV"] },
    ],
  },
  identity: {
    label: "NIN check and face match",
    does: "Compares a NIN with the national record, and the live picture with the record and the ID photo.",
    without: "Staff compare the pictures and the document themselves.",
    toggle: "service.identity_on",
    providers: [{ key: "dojah", ...DOJAH, env: ["DOJAH_APP_ID", "DOJAH_SECRET_KEY"], optional: ["DOJAH_ENV"] }],
  },
  liveness: {
    label: "Automatic live-person check",
    does: "Decides whether a real person was in front of the camera.",
    without: "The camera step still runs, and staff judge the pictures.",
    toggle: "service.liveness_on",
    providers: [
      { key: "aws", name: "AWS Rekognition Face Liveness", env: ["REKOGNITION_REGION", "REKOGNITION_ACCESS_KEY_ID", "REKOGNITION_SECRET_ACCESS_KEY"], where: "aws.amazon.com/rekognition", cost: "About 0.015 US dollars a check" },
      { key: "dojah", ...DOJAH, env: ["DOJAH_APP_ID", "DOJAH_SECRET_KEY"], optional: ["DOJAH_ENV"] },
    ],
  },
  scan: {
    label: "Virus scanning",
    does: "Scans learning materials, ID documents and chat files when they are uploaded.",
    without: "Files that can run programs are refused, but nothing looks for viruses.",
    toggle: "service.scan_on",
    providers: [{ key: "cloudmersive", name: "Cloudmersive", env: ["CLOUDMERSIVE_API_KEY"], where: "cloudmersive.com", cost: "600 scans a month free, files up to 10 MB" }],
  },
  email: {
    label: "Bulk email",
    does: "Sends newsletters from your own domain and reports deliveries, bounces and complaints.",
    without: "Newsletters go through the ordinary mailbox in small numbers, with no delivery or bounce reports.",
    providers: [{ key: "resend", name: "Resend", env: ["RESEND_API_KEY", "NEWSLETTER_FROM", "RESEND_WEBHOOK_SECRET"], where: "resend.com", cost: "Free for small numbers, then monthly. Needs your own domain." }],
  },
  payouts: {
    label: "Bank payouts",
    does: "Sends approved payouts to tutors' banks from the Flutterwave balance.",
    without: "Finance pays by bank transfer and records the bank's reference here.",
    providers: [{ key: "flutterwave", name: "Flutterwave transfers", env: ["FLUTTERWAVE_SECRET_KEY", "FLUTTERWAVE_WEBHOOK_HASH", "PAYOUTS_ENABLED"], optional: ["PAYOUTS_PROXY_URL"], where: "Flutterwave dashboard", cost: "A fee per payout. Flutterwave takes transfers only from a fixed server address, which this hosting does not have, so it also needs a proxy with one (PAYOUTS_PROXY_URL)." }],
  },
};

const has = (name: string) => {
  const v = process.env[name]?.trim();
  return name === "PAYOUTS_ENABLED" ? v === "true" : !!v;
};
export const missingEnv = (p: Provider) => p.env.filter((e) => !has(e));

/** The first provider whose keys are all there. SMS_PROVIDER or LIVENESS_PROVIDER picks one by name. */
export function providerFor(service: ServiceKey): Provider | null {
  const wanted = process.env[`${service.toUpperCase()}_PROVIDER`]?.trim().toLowerCase();
  const list = SERVICES[service].providers.filter((p) => !wanted || p.key === wanted);
  return list.find((p) => !missingEnv(p).length) ?? null;
}
export const dojahSandbox = () => process.env.DOJAH_ENV?.trim().toLowerCase() === "sandbox";
/** Practice keys return made-up answers, so they may be tried by staff but never used on a member. */
const practice = (p: Provider) => p.key === "dojah" && dojahSandbox();

/** The provider to use on a real member right now, or null when the service is off. */
export async function activeProvider(service: ServiceKey): Promise<string | null> {
  const p = providerFor(service);
  if (!p || practice(p)) return null;
  const toggle = SERVICES[service].toggle;
  return !toggle || (await getSetting(toggle)) === true ? p.key : null;
}

export type ServiceState = { key: ServiceKey; label: string; does: string; without: string; state: "no_keys" | "practice" | "ready" | "on"; canSwitch: boolean; provider: Provider | null; options: { name: string; where: string; cost: string; missing: string[] }[]; recent: { ok: number; failed: number }; last: { ok: boolean; note: string | null; at: Date } | null };

export async function serviceStates(): Promise<ServiceState[]> {
  const day = new Date(Date.now() - 7 * 86_400_000);
  const totals = await db.select({ service: serviceCalls.service, ok: sql<number>`count(*) filter (where ${serviceCalls.ok})::int`, failed: sql<number>`count(*) filter (where not ${serviceCalls.ok})::int` }).from(serviceCalls).where(gte(serviceCalls.createdAt, day)).groupBy(serviceCalls.service);
  const last = await db.selectDistinctOn([serviceCalls.service]).from(serviceCalls).orderBy(serviceCalls.service, desc(serviceCalls.createdAt));
  return Promise.all(
    SERVICE_KEYS.map(async (key) => {
      const d = SERVICES[key];
      const provider = providerFor(key);
      const t = totals.find((x) => x.service === key);
      const l = last.find((x) => x.service === key);
      return {
        key,
        label: d.label,
        does: d.does,
        without: d.without,
        state: !provider ? ("no_keys" as const) : practice(provider) ? ("practice" as const) : (await activeProvider(key)) ? ("on" as const) : ("ready" as const),
        canSwitch: !!d.toggle && !!provider && !practice(provider),
        provider,
        options: d.providers.map((p) => ({ name: p.name, where: p.where, cost: p.cost, missing: missingEnv(p) })),
        recent: { ok: t?.ok ?? 0, failed: t?.failed ?? 0 },
        last: l ? { ok: l.ok, note: l.note, at: l.createdAt } : null,
      };
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Calling a service                                                   */
/* ------------------------------------------------------------------ */

/** `retry` says whether trying again later could work. The message never repeats what the service said, which may hold personal data. */
export class ServiceError extends Error {
  constructor(
    message: string,
    public retry: boolean,
    public status?: number,
  ) {
    super(message);
  }
}

export function httpProblem(status: number): ServiceError {
  if (status === 401 || status === 403) return new ServiceError("The service refused our key.", false, status);
  if (status === 402) return new ServiceError("The account with the service has run out of money.", true, status);
  if (status === 429) return new ServiceError("Too many requests, or the monthly limit is used up.", true, status);
  if (status >= 500) return new ServiceError("The service is having trouble.", true, status);
  return new ServiceError(`The service refused the request (${status}).`, false, status);
}

/** Run one call, keep one line about how it went, and turn every failure into a ServiceError. */
export async function callService<T>(service: ServiceKey, provider: string, what: string, fn: (signal: AbortSignal) => Promise<T>, timeoutMs = 25_000): Promise<T> {
  const t0 = Date.now();
  const log = (ok: boolean, note: string | null) => db.insert(serviceCalls).values({ service, provider, what: what.slice(0, 30), ok, note: note?.slice(0, 160) ?? null, ms: Date.now() - t0 }).catch(() => undefined);
  try {
    const out = await fn(AbortSignal.timeout(timeoutMs));
    await log(true, null);
    return out;
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    const err = e instanceof ServiceError ? e : new ServiceError(name === "TimeoutError" || name === "AbortError" ? "The service took too long to answer." : "The service could not be reached.", true);
    await log(false, err.message);
    throw err;
  }
}

export async function json<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: "no-store" });
  if (!res.ok) throw httpProblem(res.status);
  const body = (await res.json().catch(() => null)) as T | null;
  if (body === null) throw new ServiceError("The service gave an answer we could not read.", true, res.status);
  return body;
}

export async function callsToday(service: ServiceKey, what: string) {
  return db.$count(serviceCalls, and(eq(serviceCalls.service, service), eq(serviceCalls.what, what), eq(serviceCalls.ok, true), gte(serviceCalls.createdAt, new Date(Date.now() - 86_400_000))));
}
export const purgeServiceCalls = async () => (await db.delete(serviceCalls).where(lt(serviceCalls.createdAt, new Date(Date.now() - 60 * 86_400_000)))).rowCount ?? 0;
