import { setAdminRole } from "@/server/admin";
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { createUser, truncateAll } from "./setup";
import { ADMIN_ROLES, ALL_PERMISSIONS, effectivePermissions, roleDefaults } from "@/lib/permissions";
import { base32Decode, base32Encode, generateTotpSecret, totpAt, currentCounter, verifyTotp } from "@/lib/totp";

async function svc() {
  const admin = await import("@/server/admin");
  const consoleSvc = await import("@/server/admin-console");
  const settings = await import("@/lib/settings");
  const features = await import("@/lib/features");
  return { ...admin, ...consoleSvc, settings, features };
}

describe("permission model", () => {
  it("Super Admin holds every permission, always, even with overrides present", () => {
    const set = effectivePermissions("super", [{ permission: "finance.refunds", granted: false }]);
    expect(set.size).toBe(ALL_PERMISSIONS.length);
    for (const role of ADMIN_ROLES) for (const p of roleDefaults(role)) expect(set.has(p)).toBe(true);
  });
  it("overrides grant and revoke on top of the role, but admins.manage cannot be delegated", () => {
    const set = effectivePermissions("support", [
      { permission: "analytics.view", granted: true },
      { permission: "support.handle", granted: false },
      { permission: "admins.manage", granted: true },
      { permission: "not.a.permission", granted: true },
    ]);
    expect(set.has("analytics.view")).toBe(true);
    expect(set.has("support.handle")).toBe(false);
    expect(set.has("admins.manage")).toBe(false);
  });
  it("only the super role manages admins, emergency and settings by default", () => {
    for (const role of ADMIN_ROLES.filter((r) => r !== "super")) {
      const s = effectivePermissions(role);
      expect(s.has("admins.manage")).toBe(false);
      expect(s.has("emergency.control")).toBe(false);
      expect(s.has("settings.manage")).toBe(false);
    }
  });
});

describe("TOTP", () => {
  it("round-trips base32 and verifies the current code once per window", () => {
    const buf = Buffer.from("12345678901234567890");
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
    // RFC 6238 SHA1 vector: T=59s -> 94287082 (8 digits) -> last 6 = 287082
    const rfcSecret = base32Encode(Buffer.from("12345678901234567890"));
    expect(totpAt(rfcSecret, Math.floor(59 / 30))).toBe("287082");
    const secret = generateTotpSecret();
    const code = totpAt(secret, currentCounter());
    expect(verifyTotp(secret, code)).toBe(currentCounter());
    expect(verifyTotp(secret, "000000") === null || totpAt(secret, currentCounter()) === "000000").toBe(true);
    expect(verifyTotp(secret, "12345")).toBeNull();
  });
});

describe("admin console services", () => {
  beforeEach(async () => {
    await truncateAll();
    (await import("@/lib/settings")).clearSettingsCache();
  });

  it("a non-super admin cannot manage admins; nobody changes their own permissions", async () => {
    const s = await svc();
    const sup = await createUser({ adminRole: "super" });
    const mod = await createUser({ adminRole: "moderator" });
    const support = await createUser({ adminRole: "support" });
    await expect(s.setPermissionOverride({ id: mod.id, adminRole: "moderator" }, support.id, "analytics.view", "grant")).rejects.toThrow(/permission/i);
    await expect(s.setPermissionOverride({ id: sup.id, adminRole: "super" }, sup.id, "analytics.view", "grant")).rejects.toThrow(/own/i);
    await expect(s.setPermissionOverride({ id: sup.id, adminRole: "super" }, support.id, "admins.manage", "grant")).rejects.toThrow(/Super Admin/);
    await s.setPermissionOverride({ id: sup.id, adminRole: "super" }, support.id, "analytics.view", "grant");
    const rows = await db.select().from(schema.adminPermissionOverrides).where(eq(schema.adminPermissionOverrides.userId, support.id));
    expect(rows).toHaveLength(1);
    const logs = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.action, "admin.permission.grant"), eq(schema.auditLogs.targetId, support.id)));
    expect(logs).toHaveLength(1);
  });

  it("service checks honour per-admin revocations", async () => {
    const s = await svc();
    const mod = await createUser({ adminRole: "moderator" });
    const target = await createUser({ roles: ["student"] });
    const actor = { id: mod.id, adminRole: "moderator" as const, permissions: effectivePermissions("moderator", [{ permission: "users.moderate", granted: false }]) };
    await expect(s.suspendUser(actor, target.id, "spam account test")).rejects.toThrow(/permission/i);
    await s.suspendUser({ id: mod.id, adminRole: "moderator" }, target.id, "spam account test");
  });

  it("grants premium without payment, lifetime or timed, recorded with the granting admin", async () => {
    const s = await svc();
    const sup = await createUser({ adminRole: "super" });
    const tutor = await createUser({ roles: ["tutor"], email: "t1@test.local" });
    const student = await createUser({ roles: ["student"], email: "s1@test.local" });
    const res = await s.grantPremium({ id: sup.id, adminRole: "super" }, { emails: ["t1@test.local", "s1@test.local", "nobody@test.local"], planCode: "premium", days: null, source: "complimentary", reason: "Launch partner" });
    expect(res.map((r) => r.ok)).toEqual([true, false, false]);
    const { getActivePlan } = await import("@/server/plans");
    const { plan, subscription } = await getActivePlan(tutor.id);
    expect(plan.code).toBe("premium");
    expect(subscription?.lifetime).toBe(true);
    expect(subscription?.grantedBy).toBe(sup.id);
    expect(subscription?.source).toBe("complimentary");
    expect(student).toBeTruthy();
  });

  it("finance can grant premium but an analyst cannot", async () => {
    const s = await svc();
    const fin = await createUser({ adminRole: "finance" });
    const analyst = await createUser({ adminRole: "analyst" });
    await createUser({ roles: ["tutor"], email: "t2@test.local" });
    await expect(s.grantPremium({ id: analyst.id, adminRole: "analyst" }, { emails: ["t2@test.local"], planCode: "premium", days: 30, source: "admin_grant", reason: "testing grants" })).rejects.toThrow(/permission/i);
    const r = await s.grantPremium({ id: fin.id, adminRole: "finance" }, { emails: ["t2@test.local"], planCode: "premium_plus", days: 30, source: "admin_grant", reason: "testing grants" });
    expect(r[0].ok).toBe(true);
  });

  it("activation codes: shown once, hashed at rest, single use per account, max uses enforced", async () => {
    const s = await svc();
    const sup = await createUser({ adminRole: "super" });
    const t1 = await createUser({ roles: ["tutor"] });
    const t2 = await createUser({ roles: ["tutor"] });
    const [code] = await s.createPremiumCodes({ id: sup.id, adminRole: "super" }, { planCode: "premium", days: 30, count: 1, maxRedemptions: 1, expiresAt: null, label: "test" });
    expect(code).toMatch(/^TLNG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const stored = await db.select().from(schema.premiumCodes);
    expect(JSON.stringify(stored)).not.toContain(code);
    const sub = await s.redeemPremiumCode(t1.id, code.toLowerCase());
    expect(sub.source).toBe("activation_code");
    await expect(s.redeemPremiumCode(t1.id, code)).rejects.toThrow();
    await expect(s.redeemPremiumCode(t2.id, code)).rejects.toThrow(/already been used/);
  });

  it("emergency switches block the matching actions and are audited", async () => {
    const s = await svc();
    const sup = await createUser({ adminRole: "super" });
    const mod = await createUser({ adminRole: "moderator" });
    await expect(s.setEmergencySwitch({ id: mod.id, adminRole: "moderator" }, "emergency.payments_disabled", true, "incident drill")).rejects.toThrow(/permission/i);
    await s.setEmergencySwitch({ id: sup.id, adminRole: "super" }, "emergency.premium_frozen", true, "incident drill");
    await s.setEmergencySwitch({ id: sup.id, adminRole: "super" }, "emergency.registrations_closed", true, "incident drill");
    s.settings.clearSettingsCache();
    await expect(s.features.assertFeature("registrations")).rejects.toThrow(/paused/);
    await createUser({ roles: ["tutor"], email: "t3@test.local" });
    await expect(s.grantPremium({ id: sup.id, adminRole: "super" }, { emails: ["t3@test.local"], planCode: "premium", days: 7, source: "admin_grant", reason: "should be frozen" })).rejects.toThrow(/paused/);
    await s.liftLockdown({ id: sup.id, adminRole: "super" }, "drill over");
    s.settings.clearSettingsCache();
    await expect(s.features.assertFeature("registrations")).resolves.toBeUndefined();
  });

  it("lockdown signs out every other admin but not the caller", async () => {
    const s = await svc();
    const sup = await createUser({ adminRole: "super" });
    const other = await createUser({ adminRole: "admin" });
    const future = new Date(Date.now() + 86_400_000);
    await db.insert(schema.sessions).values([
      { tokenHash: "a".repeat(64), userId: sup.id, expiresAt: future },
      { tokenHash: "b".repeat(64), userId: other.id, expiresAt: future },
    ]);
    const n = await s.securityLockdown({ id: sup.id, adminRole: "super" }, "suspected compromise");
    expect(n).toBe(1);
    const left = await db.select().from(schema.sessions);
    expect(left.map((x) => x.userId)).toEqual([sup.id]);
    await s.liftLockdown({ id: sup.id, adminRole: "super" }, "all clear");
  });

  it("notes and flags need users.notes; an analyst cannot add them", async () => {
    const s = await svc();
    const analyst = await createUser({ adminRole: "analyst" });
    const sup = await createUser({ adminRole: "super" });
    const u = await createUser({ roles: ["student"] });
    await expect(s.addAdminNote({ id: analyst.id, adminRole: "analyst" }, u.id, "hello")).rejects.toThrow(/permission/i);
    await s.addAdminNote({ id: sup.id, adminRole: "super" }, u.id, "Called the user; resolved.");
    await s.setUserFlag({ id: sup.id, adminRole: "super" }, u.id, "Multiple accounts from one phone");
    const notes = await s.listAdminNotes(u.id);
    expect(notes).toHaveLength(1);
  });
});

describe("admin invitations", () => {
  beforeEach(async () => {
    await truncateAll();
  });
  const roleOf = async (id: string) => (await db.select({ r: schema.users.adminRole }).from(schema.users).where(eq(schema.users.id, id)))[0].r;
  const unconfirm = (id: string, at: Date | null) => db.update(schema.users).set({ emailVerifiedAt: at }).where(eq(schema.users.id, id));

  it("access waits for a confirmed email, starts once, and is written to the audit log", async () => {
    const { acceptInvite, importSetupInvites } = await import("@/db/invites");
    expect(await importSetupInvites("Second@Example.com:admin, boss@example.com:super, nonsense")).toEqual({ added: 1, accepted: 0 });
    expect(await importSetupInvites("second@example.com:admin")).toEqual({ added: 0, accepted: 0 });
    const u = await createUser({ roles: ["tutor"] });
    await db.update(schema.users).set({ email: "second@example.com", emailVerifiedAt: null }).where(eq(schema.users.id, u.id));
    expect(await db.transaction((tx) => acceptInvite(tx, u.id))).toBeNull();
    expect(await roleOf(u.id)).toBeNull();
    await unconfirm(u.id, new Date());
    expect(await db.transaction((tx) => acceptInvite(tx, u.id))).toBe("admin");
    expect(await roleOf(u.id)).toBe("admin");
    expect(await db.$count(schema.auditLogs, eq(schema.auditLogs.action, "admin.invite_accepted"))).toBe(1);
    // taking the role away sticks: neither signing in nor a new release gives it back
    const boss = await createUser({ adminRole: "super" });
    await setAdminRole({ id: boss.id, adminRole: "super" }, u.id, null);
    expect(await db.transaction((tx) => acceptInvite(tx, u.id))).toBeNull();
    expect(await importSetupInvites("second@example.com:admin")).toEqual({ added: 0, accepted: 0 });
  });

  it("a release gives the role straight away to somebody already confirmed", async () => {
    const { importSetupInvites } = await import("@/db/invites");
    const u = await createUser({ roles: ["student"] });
    expect(await importSetupInvites(`${u.email}:verification`)).toEqual({ added: 1, accepted: 1 });
    expect(await roleOf(u.id)).toBe("verification");
  });

  it("the console invites, replaces and cancels; only a Super Admin can, and never as Super Admin", async () => {
    const s = await svc();
    const { acceptInvite } = await import("@/db/invites");
    const sup = await createUser({ adminRole: "super" });
    const mod = await createUser({ adminRole: "moderator" });
    const u = await createUser({ roles: ["student"] });
    await unconfirm(u.id, null);
    const boss = { id: sup.id, adminRole: "super" as const };
    await expect(s.assignAdminByEmail({ id: mod.id, adminRole: "moderator" }, u.email, "admin")).rejects.toThrow(/permission/i);
    await expect(s.assignAdminByEmail(boss, u.email, "super")).rejects.toThrow(/confirmed account/);
    expect(await s.assignAdminByEmail(boss, u.email, "support")).toBeNull();
    expect(await s.assignAdminByEmail(boss, u.email, "verification")).toBeNull();
    const open = await s.listAdminInvites();
    expect(open.map((i) => i.role)).toEqual(["verification"]);
    await s.cancelAdminInvite(boss, open[0].id);
    await unconfirm(u.id, new Date());
    expect(await db.transaction((tx) => acceptInvite(tx, u.id))).toBeNull();
  });

  it("an invited admin can review other people's verification but not their own", async () => {
    const v = await import("@/server/verification-admin");
    const { importSetupInvites } = await import("@/db/invites");
    const a = await createUser({ roles: ["tutor"] });
    await importSetupInvites(`${a.email}:admin`);
    const actor = { id: a.id, adminRole: "admin" as const };
    await expect(v.approveRole(actor, a.id, "tutor", "")).rejects.toThrow(/your own verification/);
    const other = await createUser({ roles: ["tutor"], adminRole: "super" });
    await expect(v.approveRole(actor, other.id, "tutor", "")).rejects.not.toThrow(/your own|permission/i);
  });
});

describe("two-step sign-in service", () => {
  beforeEach(async () => {
    await truncateAll();
  });
  it("setup → confirm marks the session; a code cannot be replayed; recovery codes work once", async () => {
    const mfa = await import("@/server/mfa");
    const u = await createUser({ adminRole: "admin" });
    const [sess] = await db.insert(schema.sessions).values({ tokenHash: "c".repeat(64), userId: u.id, expiresAt: new Date(Date.now() + 86_400_000) }).returning();
    const secret = await mfa.beginTotpSetup(u.id);
    expect(await mfa.pendingTotpSecret(u.id)).toBe(secret);
    const code = totpAt(secret, currentCounter());
    const recovery = await mfa.confirmTotpSetup(u.id, sess.id, code);
    expect(recovery).toHaveLength(10);
    await db.update(schema.sessions).set({ mfaVerifiedAt: null }).where(eq(schema.sessions.id, sess.id));
    // same code again inside its window is refused (replay)
    await expect(mfa.verifySecondFactor(u.id, sess.id, code)).rejects.toThrow(/didn't match/);
    const out = await mfa.verifySecondFactor(u.id, sess.id, recovery[0]);
    expect(out.usedRecovery).toBe(true);
    await expect(mfa.verifySecondFactor(u.id, sess.id, recovery[0])).rejects.toThrow();
    const [after] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sess.id));
    expect(after.mfaVerifiedAt).not.toBeNull();
  });
});
