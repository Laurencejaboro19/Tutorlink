"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { clientIp, getCurrentSession, verifyPassword } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { safeRedirectPath } from "@/lib/validation";
import { securityNotice } from "./my-account";
import { beginTotpSetup, confirmTotpSetup, disableTotp, verifySecondFactor } from "./mfa";

type R = ActionResult<{ redirectTo?: string; recoveryCodes?: string[]; secret?: string }> | null;

async function current() {
  const c = await getCurrentSession();
  if (!c) throw Object.assign(new Error("Please sign in."), { status: 401 });
  return c;
}

export async function startTwoStepSetupAction(): Promise<R> {
  try {
    const { user } = await current();
    const secret = await beginTotpSetup(user.id);
    return succeed({ secret, redirectTo: "/security/two-step?setup=1" });
  } catch (e) {
    return toActionError(e);
  }
}

export async function confirmTwoStepSetupAction(_p: R, fd: FormData): Promise<R> {
  try {
    const { user, session } = await current();
    const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code").safeParse(fd.get("code"));
    if (!code.success) return fail("Enter the 6-digit code from your authenticator app.", { code: ["Enter the 6-digit code"] });
    const recoveryCodes = await confirmTotpSetup(user.id, session.id, code.data);
    await securityNotice(user.id, "Two-step sign-in is on", "Your account now asks for a code from your authenticator app.");
    return succeed({ recoveryCodes }, "Two-step sign-in is on.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function verifyTwoStepAction(_p: R, fd: FormData): Promise<R> {
  try {
    const { user, session } = await current();
    const code = String(fd.get("code") ?? "");
    if (!code.trim()) return fail("Enter your code.", { code: ["Enter your code"] });
    const ip = clientIp(await headers());
    const out = await verifySecondFactor(user.id, session.id, code, ip);
    const next = safeRedirectPath(String(fd.get("next") ?? "")) ?? (user.adminRole ? "/admin" : "/dashboard");
    return succeed({ redirectTo: next }, out.usedRecovery ? `Recovery code accepted. ${out.recoveryLeft} left — set up a new device soon.` : undefined);
  } catch (e) {
    return toActionError(e);
  }
}

export async function disableOwnTwoStepAction(_p: R, fd: FormData): Promise<R> {
  try {
    const { user, session } = await current();
    if (!(await rateLimit(`mfa-disable:${user.id}`, 5, 900))) return fail("Too many attempts. Try again later.");
    if (!(await verifyPassword(user.passwordHash, String(fd.get("password") ?? "")))) return fail("Password is incorrect.", { password: ["Incorrect"] });
    await verifySecondFactor(user.id, session.id, String(fd.get("code") ?? ""));
    await disableTotp(user.id, user.id, "turned off by the account owner");
    await securityNotice(user.id, "Two-step sign-in was turned off", "Your account no longer asks for a code when you sign in.");
    return succeed({ redirectTo: "/security/two-step" }, "Two-step sign-in is off.");
  } catch (e) {
    return toActionError(e);
  }
}
