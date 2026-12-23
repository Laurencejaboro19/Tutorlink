import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { phoneCodes, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { safeEqual } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { keyedHash } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { getSetting } from "@/lib/settings";
import { syncVerification } from "@/server/access";
import { sendCode } from "@/server/providers/dojah";
import { sendText } from "@/server/providers/termii";
import { activeProvider, callsToday, ServiceError } from "@/server/services";

/** Confirming a phone number with a code sent by text message. Off until a service is connected. */
const MINUTES = 10;
const MAX_TRIES = 5;
const hashOf = (userId: string, phone: string, code: string) => keyedHash("phone-code", `${userId}:${phone}:${code}`);

export async function deliverCode(provider: string, phone: string, code: string) {
  if (provider === "termii") return sendText(phone, `${code} is your ${APP_NAME} code. It works for ${MINUTES} minutes. Do not share it with anyone, including our staff.`);
  if (provider === "dojah") return sendCode(phone, code, MINUTES);
  throw new DomainError("Text message codes are not available yet.");
}

export async function sendPhoneCode(userId: string): Promise<{ phone: string }> {
  const provider = await activeProvider("sms");
  if (!provider) throw new DomainError("Text message codes are not available yet. Our team confirms your number by calling it.");
  const [u] = await db.select({ phone: users.phone, at: users.phoneVerifiedAt }).from(users).where(eq(users.id, userId));
  if (!u?.phone) throw new DomainError("Add your phone number in your account first.");
  if (u.at) throw new DomainError("Your number is already confirmed.");
  // Nigerian mobile numbers only: numbers abroad are how message fraud runs up a bill.
  if (!/^\+234[789][01]\d{8}$/.test(u.phone)) throw new DomainError("We can only text Nigerian mobile numbers. Check your number in your account.");
  if (!(await rateLimit(`sms:min:${userId}`, 1, 60))) throw new DomainError("Wait a minute before asking for another code.", "rate_limited");
  if (!(await rateLimit(`sms:user:${userId}`, 4, 3600)) || !(await rateLimit(`sms:phone:${u.phone}`, 6, 86_400))) throw new DomainError("Too many codes were sent to you. Try again later.", "rate_limited");
  if ((await callsToday("sms", "code")) >= (await getSetting("sms.daily_cap"))) throw new DomainError("We cannot send more codes today. Try again tomorrow, or our team will call you.", "rate_limited");
  const code = String(randomInt(100_000, 1_000_000));
  try {
    await deliverCode(provider, u.phone, code);
  } catch (e) {
    if (e instanceof ServiceError) throw new DomainError("We could not send the code just now. Please try again in a few minutes.");
    throw e;
  }
  await db.transaction(async (tx) => {
    // Only the newest code works.
    await tx.update(phoneCodes).set({ expiresAt: new Date() }).where(and(eq(phoneCodes.userId, userId), isNull(phoneCodes.usedAt), gt(phoneCodes.expiresAt, new Date())));
    await tx.insert(phoneCodes).values({ userId, phone: u.phone!, codeHash: hashOf(userId, u.phone!, code), provider, expiresAt: new Date(Date.now() + MINUTES * 60_000) });
    await audit({ actorId: userId, action: "phone.code_sent", targetType: "user", targetId: userId, after: { provider } }, tx);
  });
  return { phone: u.phone };
}

export async function confirmPhoneCode(userId: string, raw: string): Promise<void> {
  const code = raw.replace(/\D/g, "");
  if (code.length !== 6) throw new DomainError("Enter the 6 numbers from the text message.");
  if (!(await rateLimit(`sms:try:${userId}`, 20, 3600))) throw new DomainError("Too many tries. Wait an hour.", "rate_limited");
  const outcome = await db.transaction(async (tx) => {
    const [u] = await tx.select({ phone: users.phone, at: users.phoneVerifiedAt }).from(users).where(eq(users.id, userId)).for("update");
    if (u?.at) return "done" as const;
    const [row] = await tx.select().from(phoneCodes).where(and(eq(phoneCodes.userId, userId), isNull(phoneCodes.usedAt), gt(phoneCodes.expiresAt, new Date()))).orderBy(desc(phoneCodes.createdAt)).limit(1).for("update");
    // The number may have been changed after the code went out.
    if (!row || row.phone !== u?.phone || row.attempts >= MAX_TRIES) return "gone" as const;
    await tx.update(phoneCodes).set({ attempts: sql`${phoneCodes.attempts} + 1` }).where(eq(phoneCodes.id, row.id));
    if (!safeEqual(row.codeHash, hashOf(userId, row.phone, code))) return "wrong" as const;
    const now = new Date();
    await tx.update(phoneCodes).set({ usedAt: now }).where(eq(phoneCodes.id, row.id));
    await tx.update(users).set({ phoneVerifiedAt: now, updatedAt: now }).where(eq(users.id, userId));
    await audit({ actorId: userId, action: "access.phone_confirmed", targetType: "user", targetId: userId, after: { by: "code", provider: row.provider } }, tx);
    await syncVerification(tx, userId, { actorId: userId });
    return "done" as const;
  });
  if (outcome === "gone") throw new DomainError("That code has run out. Ask for a new one.");
  if (outcome === "wrong") throw new DomainError("That is not the code we sent. Check the message and try again.");
}
