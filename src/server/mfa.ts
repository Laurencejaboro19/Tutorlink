import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { sha256 } from "@/lib/auth";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { generateRecoveryCodes, generateTotpSecret, verifyTotp } from "@/lib/totp";

/**
 * Two-step sign-in (TOTP) for admins.
 *  - Setup: a secret is generated and kept encrypted but not active until the first valid
 *    code confirms the authenticator app; ten single-use recovery codes are issued once.
 *  - Verify: a valid code marks the current session (sessions.mfa_verified_at), which the
 *    admin guards require; sensitive actions need that mark to be recent (step-up).
 *  - Replay: each 30-second code can be used once per user; attempts are rate-limited.
 */

export async function beginTotpSetup(userId: string) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw new DomainError("User not found.");
  if (user.mfaEnabledAt) throw new DomainError("Two-step sign-in is already on. Turn it off first to set up a new device.");
  const secret = generateTotpSecret();
  await db.update(users).set({ mfaSecret: encryptSecret(secret), updatedAt: new Date() }).where(eq(users.id, userId));
  return secret;
}

/** The pending (not yet confirmed) secret, so the setup page can be reloaded without changing it. */
export async function pendingTotpSecret(userId: string): Promise<string | null> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { mfaSecret: true, mfaEnabledAt: true } });
  if (!user?.mfaSecret || user.mfaEnabledAt) return null;
  try {
    return decryptSecret(user.mfaSecret);
  } catch {
    return null;
  }
}

async function checkCode(userId: string, secretEnc: string, code: string): Promise<boolean> {
  if (!(await rateLimit(`totp:${userId}`, 8, 300))) throw new DomainError("Too many attempts. Wait five minutes and try again.");
  let secret: string;
  try {
    secret = decryptSecret(secretEnc);
  } catch {
    throw new DomainError("Two-step sign-in could not be read on this server. Ask another super admin to reset it.");
  }
  const counter = verifyTotp(secret, code);
  if (counter === null) return false;
  // A code may be used once: a second use inside the same window is refused.
  return rateLimit(`totp-used:${userId}:${counter}`, 1, 120);
}

export async function confirmTotpSetup(userId: string, sessionId: string, code: string) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user?.mfaSecret) throw new DomainError("Start the setup again.");
  if (user.mfaEnabledAt) throw new DomainError("Two-step sign-in is already on.");
  if (!(await checkCode(userId, user.mfaSecret, code))) throw new DomainError("That code didn't match. Check the time on your phone and try the newest code.");
  const recovery = generateRecoveryCodes();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(users).set({ mfaEnabledAt: now, mfaRecoveryHashes: recovery.map((c) => sha256(c.toUpperCase())), updatedAt: now }).where(eq(users.id, userId));
    await tx.update(sessions).set({ mfaVerifiedAt: now }).where(eq(sessions.id, sessionId));
    await audit({ actorId: userId, actorRole: user.adminRole, action: "security.mfa_enabled", targetType: "user", targetId: userId }, tx);
  });
  return recovery;
}

/** Verify a TOTP or recovery code and mark this session as two-step verified. */
export async function verifySecondFactor(userId: string, sessionId: string, code: string, ip?: string | null) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user?.mfaEnabledAt || !user.mfaSecret) throw new DomainError("Two-step sign-in is not set up for this account.");
  const clean = code.trim().toUpperCase();
  let ok = false;
  let usedRecovery = false;
  if (/^\d{6}$/.test(clean.replace(/\s/g, ""))) {
    ok = await checkCode(userId, user.mfaSecret, clean);
  } else if (/^[A-Z2-7]{4}-?[A-Z2-7]{4}$/.test(clean)) {
    if (!(await rateLimit(`totp:${userId}`, 8, 300))) throw new DomainError("Too many attempts. Wait five minutes and try again.");
    const normalised = clean.includes("-") ? clean : `${clean.slice(0, 4)}-${clean.slice(4)}`;
    const h = sha256(normalised);
    const remaining = (user.mfaRecoveryHashes ?? []).filter((x) => x !== h);
    if (remaining.length < (user.mfaRecoveryHashes ?? []).length) {
      ok = true;
      usedRecovery = true;
      await db.update(users).set({ mfaRecoveryHashes: remaining }).where(eq(users.id, userId));
    }
  }
  if (!ok) {
    await audit({ actorId: userId, actorRole: user.adminRole, action: "security.mfa_failed", targetType: "user", targetId: userId, ip });
    throw new DomainError("That code didn't match. Try the newest code from your authenticator app.");
  }
  await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
  await audit({ actorId: userId, actorRole: user.adminRole, action: usedRecovery ? "security.mfa_recovery_used" : "security.mfa_verified", targetType: "user", targetId: userId, ip });
  return { usedRecovery, recoveryLeft: usedRecovery ? (user.mfaRecoveryHashes ?? []).length - 1 : (user.mfaRecoveryHashes ?? []).length };
}

/** Turn two-step sign-in off for yourself (needs a valid code) or, as super admin, for another admin. */
export async function disableTotp(actorId: string, targetUserId: string, reason: string) {
  await db.transaction(async (tx) => {
    await tx.update(users).set({ mfaSecret: null, mfaEnabledAt: null, mfaRecoveryHashes: null, updatedAt: new Date() }).where(eq(users.id, targetUserId));
    await tx.update(sessions).set({ mfaVerifiedAt: null }).where(eq(sessions.userId, targetUserId));
    await audit({ actorId, action: "security.mfa_disabled", targetType: "user", targetId: targetUserId, after: { reason } }, tx);
  });
}
