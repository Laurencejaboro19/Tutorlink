import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { adminPermissionOverrides, oneTimeTokens, sessions, users } from "@/db/schema";
import { effectivePermissions, STEP_UP_PERMISSIONS, type AdminRole, type Permission } from "./permissions";
import { homeHref } from "./brand";
import { PATH_HEADER } from "./request-path";
import { getSetting } from "./settings";
import { safeRedirectPath } from "./validation";

export const SESSION_COOKIE = "tl_session";
const SESSION_DAYS = 30;

export type CurrentUser = typeof users.$inferSelect;

/* ---------- passwords ---------- */

export async function hashPassword(password: string) {
  return argonHash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(hashed: string, password: string) {
  try {
    return await argonVerify(hashed, password);
  } catch {
    return false;
  }
}

/* ---------- tokens ---------- */

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(input: string) {
  return createHash("sha256").update(input).digest("hex");
}

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/* ---------- sessions ---------- */

export async function createSession(userId: string) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  const h = await headers();
  await db.insert(sessions).values({
    tokenHash: sha256(token),
    userId,
    expiresAt,
    userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
    ip: clientIp(h),
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(SESSION_COOKIE);
}

export async function destroyAllSessions(userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** Sign out every device except the one making this request. */
export async function destroyOtherSessions(userId: string) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const keep = token ? sha256(token) : "";
  await db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, keep)));
}

export function clientIp(h: Headers) {
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim().slice(0, 64) || null;
}

export type CurrentSession = typeof sessions.$inferSelect;

/** Resolve the signed-in user and their session row for this request (memoised per request). */
export const getCurrentSession = cache(async (): Promise<{ user: CurrentUser; session: CurrentSession } | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await db
    .select({ user: users, session: sessions })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date()), isNull(users.deletedAt)))
    .limit(1);
  const hit = row[0];
  if (!hit || hit.user.status === "suspended") return null;
  return hit;
});

/** Resolve the signed-in user for this request (memoised per request). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  return (await getCurrentSession())?.user ?? null;
});

/* ---------- guards (server-side authorisation) ---------- */

export class AuthError extends Error {
  constructor(
    message: string,
    public status: 401 | 403 = 403,
  ) {
    super(message);
  }
}

/** The page being asked for, so signing in can lead back to it. Null outside the signed-in areas. */
export async function requestedPath() {
  return safeRedirectPath((await headers()).get(PATH_HEADER));
}

export async function requireUser(opts: { allowIncompleteOnboarding?: boolean } = {}) {
  const user = await getCurrentUser();
  if (!user) {
    const path = await requestedPath();
    redirect(path ? `/login?next=${encodeURIComponent(path)}` : "/login");
  }
  if (!opts.allowIncompleteOnboarding && user.onboardingStep !== "complete") redirect("/onboarding");
  return user;
}

export async function requireStudent() {
  const user = await requireUser();
  if (!user.isStudent) redirect("/account/roles?need=student");
  return user;
}

export async function requireTutor() {
  const user = await requireUser();
  if (!user.isTutor) redirect("/account/roles?need=tutor");
  return user;
}

export type { AdminRole, Permission } from "./permissions";

export type AdminUser = CurrentUser & { adminRole: AdminRole; permissions: Set<Permission> };

/** Effective permissions for an admin (role defaults + per-admin overrides; super = everything). */
export const loadAdminPermissions = cache(async (userId: string, role: AdminRole | null): Promise<Set<Permission>> => {
  if (!role) return new Set();
  if (role === "super") return effectivePermissions("super");
  const overrides = await db
    .select({ permission: adminPermissionOverrides.permission, granted: adminPermissionOverrides.granted })
    .from(adminPermissionOverrides)
    .where(eq(adminPermissionOverrides.userId, userId));
  return effectivePermissions(role, overrides);
});

/** Is two-step sign-in satisfied for this admin session (enrolled, and verified in this session)? */
export async function adminMfaState(user: CurrentUser, session: CurrentSession): Promise<"ok" | "setup" | "verify"> {
  const required = await getSetting("security.admin_mfa_required");
  if (!user.mfaEnabledAt) return required ? "setup" : "ok";
  return session.mfaVerifiedAt ? "ok" : "verify";
}

/** The two-step page, remembering where the admin was going. */
export async function twoStepHref(state: "setup" | "verify", fallback: string) {
  return `/security/two-step?${state === "setup" ? "setup=1&" : ""}next=${encodeURIComponent((await requestedPath()) ?? fallback)}`;
}

/**
 * Page guard for the admin area. `need` is a permission (or list, any-of). With no `need`,
 * any admin role may enter. Two-step sign-in is enforced here for every admin page.
 */
export async function requireAdmin(need?: Permission | Permission[]): Promise<AdminUser> {
  const user = await requireUser();
  const current = await getCurrentSession();
  if (!user.adminRole || !current) redirect(homeHref(user));
  const mfa = await adminMfaState(user, current.session);
  if (mfa !== "ok") redirect(await twoStepHref(mfa, "/admin"));
  const permissions = await loadAdminPermissions(user.id, user.adminRole);
  const needs = need === undefined ? [] : Array.isArray(need) ? need : [need];
  if (needs.length && !needs.some((p) => permissions.has(p))) redirect("/admin?denied=1");
  return Object.assign(user, { adminRole: user.adminRole as AdminRole, permissions });
}

/** Variant for server actions / route handlers: throws instead of redirecting. */
export async function assertUser() {
  const user = await getCurrentUser();
  if (!user) throw new AuthError("Please sign in.", 401);
  return user;
}

export async function assertRole(role: "student" | "tutor") {
  const user = await assertUser();
  if (role === "student" && !user.isStudent) throw new AuthError("Student access required.");
  if (role === "tutor" && !user.isTutor) throw new AuthError("Tutor access required.");
  if (user.onboardingStep !== "complete") throw new AuthError("Finish onboarding first.");
  return user;
}

/**
 * Action guard: the caller must be an admin holding `need` (any-of), with two-step sign-in
 * satisfied. Permissions in STEP_UP_PERMISSIONS also need a recent two-step confirmation
 * (see confirmStepUp) — the service layer re-checks the permission on the actor.
 */
export async function assertAdmin(need?: Permission | Permission[]): Promise<AdminUser> {
  const current = await getCurrentSession();
  if (!current) throw new AuthError("Please sign in.", 401);
  const { user, session } = current;
  if (!user.adminRole) throw new AuthError("Admin access required.");
  const mfa = await adminMfaState(user, session);
  if (mfa !== "ok") throw new AuthError("Confirm your two-step sign-in code first (Security → Two-step sign-in).");
  const permissions = await loadAdminPermissions(user.id, user.adminRole);
  const needs = need === undefined ? [] : Array.isArray(need) ? need : [need];
  if (needs.length && !needs.some((p) => permissions.has(p))) throw new AuthError("You don't have permission to do that.");
  if (needs.length && needs.every((p) => STEP_UP_PERMISSIONS.includes(p))) {
    const minutes = await getSetting("security.step_up_minutes");
    const fresh = session.mfaVerifiedAt && Date.now() - session.mfaVerifiedAt.getTime() < minutes * 60_000;
    if (user.mfaEnabledAt && !fresh) throw new AuthError("For your security, enter your current two-step code to confirm this action.");
  }
  return Object.assign(user, { adminRole: user.adminRole as AdminRole, permissions });
}

/* ---------- one-time tokens (email verification / password reset) ---------- */

export type TokenPurpose = (typeof oneTimeTokens.purpose.enumValues)[number];

export async function issueOneTimeToken(userId: string, purpose: TokenPurpose, ttlMinutes = 60) {
  const token = randomToken(24);
  await db.insert(oneTimeTokens).values({
    userId,
    purpose,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
  });
  return token;
}

export async function consumeOneTimeToken(token: string, purpose: TokenPurpose) {
  return db.transaction(async (tx) => {
    const row = await tx.query.oneTimeTokens.findFirst({
      where: and(eq(oneTimeTokens.tokenHash, sha256(token)), eq(oneTimeTokens.purpose, purpose), isNull(oneTimeTokens.usedAt), gt(oneTimeTokens.expiresAt, new Date())),
    });
    if (!row) return null;
    await tx.update(oneTimeTokens).set({ usedAt: new Date() }).where(eq(oneTimeTokens.id, row.id));
    return row.userId;
  });
}
