"use server";

import { z } from "zod";
import { assertAdmin, getCurrentSession } from "@/lib/auth";
import { ADMIN_ROLES, PERMISSIONS, type Permission } from "@/lib/permissions";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, uuidSchema } from "@/lib/validation";
import { requirePermission, type AdminActor } from "./admin";
import {
  addAdminNote,
  assignAdminByEmail,
  cancelAdminInvite,
  createPremiumCodes,
  extendSubscription,
  grantPremium,
  liftLockdown,
  resetAdminMfa,
  revokeAdminSessions,
  revokePremiumCode,
  scheduleSubscriptionEnd,
  securityLockdown,
  setEmergencySwitch,
  setPermissionOverride,
  setUserFlag,
  EMERGENCY_KEYS,
} from "./admin-console";
import { verifySecondFactor } from "./mfa";

type R = ActionResult<{ redirectTo?: string; codes?: string[]; results?: { email: string; ok: boolean; message: string }[] }> | null;

const confirmed = z.literal("on", { error: "Tick “I understand” to continue." });
const reason = z.string().trim().min(5, "Give a reason (at least 5 characters)").max(2000);

async function handle<T extends z.ZodTypeAny>(permission: Permission, schema: T, formData: FormData, fn: (actor: AdminActor, data: z.infer<T>) => Promise<string | R | void>): Promise<R> {
  try {
    const stepUp = String(formData.get("stepUpCode") ?? "").trim();
    if (stepUp) {
      const current = await getCurrentSession();
      if (current) await verifySecondFactor(current.user.id, current.session.id, stepUp);
    }
    const user = await assertAdmin(permission);
    const actor: AdminActor = { id: user.id, adminRole: user.adminRole, permissions: user.permissions };
    requirePermission(actor, permission);
    const parsed = parseForm(schema, formData);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const out = await fn(actor, parsed.data);
    if (typeof out === "string") return succeed(undefined, out);
    return out ?? succeed(undefined, "Done.");
  } catch (e) {
    return toActionError(e);
  }
}

/* ---- users ---- */

export async function addAdminNoteAction(_p: R, fd: FormData): Promise<R> {
  return handle("users.notes", z.object({ userId: uuidSchema, body: z.string().trim().min(2, "Write a note").max(4000) }), fd, async (a, d) => {
    await addAdminNote(a, d.userId, d.body);
    return "Note added.";
  });
}

export async function flagUserAction(_p: R, fd: FormData): Promise<R> {
  return handle("users.notes", z.object({ userId: uuidSchema, mode: z.enum(["flag", "unflag"]), reason: z.string().trim().max(2000).optional().default("") }), fd, async (a, d) => {
    if (d.mode === "flag" && d.reason.length < 5) return fail("Give a reason (at least 5 characters).", { reason: ["At least 5 characters"] });
    await setUserFlag(a, d.userId, d.mode === "flag" ? d.reason : null);
    return d.mode === "flag" ? "Account flagged as suspicious." : "Flag cleared.";
  });
}

/* ---- admins ---- */

export async function assignAdminAction(_p: R, fd: FormData): Promise<R> {
  return handle("admins.manage", z.object({ email: z.string().trim().email("Enter an email"), role: z.enum(ADMIN_ROLES), confirm: confirmed }), fd, async (a, d) => {
    const u = await assignAdminByEmail(a, d.email, d.role);
    if (!u) return "No confirmed account uses that email yet. The access is waiting for them: it starts when they sign up with that email and confirm it.";
    return `${u.fullName} is now ${d.role === "super" ? "a Super Admin" : `an admin (${d.role})`}.`;
  });
}

export async function cancelInviteAction(_p: R, fd: FormData): Promise<R> {
  return handle("admins.manage", z.object({ id: uuidSchema }), fd, async (a, d) => {
    await cancelAdminInvite(a, d.id);
    return "Invitation cancelled.";
  });
}

export async function setPermissionAction(_p: R, fd: FormData): Promise<R> {
  const perms = Object.keys(PERMISSIONS) as [Permission, ...Permission[]];
  return handle("admins.manage", z.object({ userId: uuidSchema, permission: z.enum(perms), mode: z.enum(["grant", "revoke", "default"]) }), fd, async (a, d) => {
    await setPermissionOverride(a, d.userId, d.permission, d.mode);
    return d.mode === "default" ? "Back to the role default." : d.mode === "grant" ? "Permission granted." : "Permission revoked.";
  });
}

export async function revokeAdminSessionsAction(_p: R, fd: FormData): Promise<R> {
  return handle("admins.manage", z.object({ userId: uuidSchema, confirm: confirmed }), fd, async (a, d) => {
    const n = await revokeAdminSessions(a, { userId: d.userId });
    return `Signed out of ${n} session${n === 1 ? "" : "s"}.`;
  });
}

export async function resetAdminMfaAction(_p: R, fd: FormData): Promise<R> {
  return handle("admins.manage", z.object({ userId: uuidSchema, reason, confirm: confirmed }), fd, async (a, d) => {
    await resetAdminMfa(a, d.userId, d.reason);
    return "Two-step sign-in reset. They'll set it up again at their next admin visit.";
  });
}

/* ---- premium ---- */

const plan = z.enum(["premium", "premium_plus"]);
const duration = z.union([z.literal("lifetime"), z.coerce.number().int().min(1, "At least 1 day").max(3650)]);

export async function grantPremiumAction(_p: R, fd: FormData): Promise<R> {
  return handle(
    "premium.grant",
    z.object({ emails: z.string().trim().min(3, "Add at least one email"), planCode: plan, duration, source: z.enum(["admin_grant", "complimentary", "promotional"]), reason, startNow: z.literal("on").optional(), confirm: confirmed }),
    fd,
    async (a, d) => {
      const emails = d.emails.split(/[\s,;]+/).filter(Boolean);
      const results = await grantPremium(a, { emails, planCode: d.planCode, days: d.duration === "lifetime" ? null : d.duration, source: d.source, reason: d.reason, startNow: d.startNow === "on" });
      const ok = results.filter((r) => r.ok).length;
      return succeed({ results }, `Granted to ${ok} of ${results.length}.`);
    },
  );
}

export async function extendSubscriptionAction(_p: R, fd: FormData): Promise<R> {
  return handle("subscriptions.manage", z.object({ subscriptionId: uuidSchema, days: z.coerce.number().int().min(1).max(3650), reason }), fd, async (a, d) => {
    const until = await extendSubscription(a, d.subscriptionId, d.days, d.reason);
    return `Extended until ${until.toDateString()}.`;
  });
}

export async function scheduleEndAction(_p: R, fd: FormData): Promise<R> {
  return handle("subscriptions.manage", z.object({ subscriptionId: uuidSchema, endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"), reason }), fd, async (a, d) => {
    // End of that day in Lagos (UTC+1).
    const endsAt = new Date(`${d.endsOn}T22:59:59Z`);
    await scheduleSubscriptionEnd(a, d.subscriptionId, endsAt, d.reason);
    return `Will end on ${d.endsOn}.`;
  });
}

export async function createCodesAction(_p: R, fd: FormData): Promise<R> {
  return handle(
    "premium.grant",
    z.object({ planCode: plan, duration, count: z.coerce.number().int().min(1).max(100), maxRedemptions: z.coerce.number().int().min(1).max(10000), expiresOn: z.string().optional().default(""), label: z.string().trim().max(120).optional().default("") }),
    fd,
    async (a, d) => {
      const expiresAt = d.expiresOn ? new Date(`${d.expiresOn}T22:59:59Z`) : null;
      const codes = await createPremiumCodes(a, { planCode: d.planCode, days: d.duration === "lifetime" ? null : d.duration, count: d.count, maxRedemptions: d.maxRedemptions, expiresAt, label: d.label });
      return succeed({ codes }, `${codes.length} code${codes.length === 1 ? "" : "s"} created. Copy them now — they are not shown again.`);
    },
  );
}

export async function revokeCodeAction(_p: R, fd: FormData): Promise<R> {
  return handle("premium.grant", z.object({ codeId: uuidSchema }), fd, async (a, d) => {
    await revokePremiumCode(a, d.codeId);
    return "Code revoked.";
  });
}

/* ---- emergency ---- */

export async function emergencySwitchAction(_p: R, fd: FormData): Promise<R> {
  return handle("emergency.control", z.object({ key: z.enum(EMERGENCY_KEYS), value: z.enum(["on", "off"]), reason, confirm: confirmed }), fd, async (a, d) => {
    await setEmergencySwitch(a, d.key, d.value === "on", d.reason);
    return `${d.value === "on" ? "Switched on" : "Switched off"}. Takes effect within 30 seconds.`;
  });
}

export async function disabledFeaturesAction(_p: R, fd: FormData): Promise<R> {
  return handle("emergency.control", z.object({ features: z.array(z.string()).optional(), reason, maintenanceMessage: z.string().trim().max(300).optional().default("") }), fd, async (a, d) => {
    const list = (d.features ?? []).filter((f) => ["bookings", "challenges", "messaging", "referrals", "uploads"].includes(f));
    await setEmergencySwitch(a, "emergency.disabled_features", list.join(","), d.reason);
    await setEmergencySwitch(a, "emergency.maintenance_message", d.maintenanceMessage, d.reason);
    return list.length ? `Switched off: ${list.join(", ")}.` : "All features are on.";
  });
}

export async function lockdownAction(_p: R, fd: FormData): Promise<R> {
  return handle("emergency.control", z.object({ mode: z.enum(["lock", "lift"]), reason, confirm: confirmed }), fd, async (a, d) => {
    if (d.mode === "lock") {
      const n = await securityLockdown(a, d.reason);
      return `Lockdown on: payments, premium and sign-ups paused, maintenance on, ${n} admin session${n === 1 ? "" : "s"} signed out.`;
    }
    await liftLockdown(a, d.reason);
    return "Lockdown lifted. Payments, premium, sign-ups and normal service are back on.";
  });
}
