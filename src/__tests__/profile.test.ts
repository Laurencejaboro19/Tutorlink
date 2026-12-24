import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { allowAdminChange } from "@/db/admin-change";
import { accountRequests, auditLogs, learners, oneTimeTokens, users, verificationProfiles } from "@/db/schema";
import { hashPassword, issueOneTimeToken, type CurrentUser } from "@/lib/auth";
import type { AdminActor } from "@/server/admin";
import { saveSelfLearner } from "@/server/learners";
import { askIdentityChange, cancelEmailChange, confirmEmailChange, decideIdentityChange, listIdentityChanges, openRequest, profileCompletion, savePersonal, startEmailChange } from "@/server/profile";
import { createUser, truncateAll } from "./setup";

const sent = vi.hoisted(() => [] as { to: string; subject: string; debugLink?: string }[]);
vi.mock("@/lib/email", async (orig) => ({ ...(await orig<typeof import("@/lib/email")>()), sendEmail: async (m: { to: string; subject: string; debugLink?: string }) => (sent.push(m), { delivered: true }) }));

const reload = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id) })) as CurrentUser;
const dobOf = async (id: string) => (await db.query.learners.findFirst({ where: and(eq(learners.userId, id), eq(learners.kind, "self")) }))?.dateOfBirth ?? null;
const code = async (p: Promise<unknown>) => p.then(() => null).catch((e) => (e as { cause?: { code?: string } }).cause?.code);

beforeEach(async () => {
  sent.length = 0;
  await truncateAll();
});

describe("the database guards admin roles by itself", () => {
  const set = (id: string, role: "admin" | "super" | null) => db.update(users).set({ adminRole: role }).where(eq(users.id, id));
  it("refuses a change nobody with authority made", async () => {
    const u = await createUser({ isStudent: true });
    expect(await code(set(u.id, "admin"))).toBe("TLV01");
    const mod = await createUser({ adminRole: "moderator" });
    for (const by of [mod.id, u.id]) {
      expect(await code(db.transaction(async (tx) => (await allowAdminChange(tx, { superAdmin: by }), tx.update(users).set({ adminRole: "admin" }).where(eq(users.id, u.id)))))).toBe("TLV01");
    }
    // An invitation has to exist, and the first setup only ever makes a Super Admin.
    for (const by of ["invite", "setup"] as const) {
      expect(await code(db.transaction(async (tx) => (await allowAdminChange(tx, by), tx.update(users).set({ adminRole: "admin" }).where(eq(users.id, u.id)))))).toBe("TLV01");
    }
    expect((await reload(u.id)).adminRole).toBeNull();
  });
  it("lets a Super Admin through, but not to change their own role", async () => {
    const boss = await createUser({ adminRole: "super" });
    const u = await createUser({ isStudent: true });
    const as = (id: string, role: "admin" | null) => db.transaction(async (tx) => (await allowAdminChange(tx, { superAdmin: boss.id }), tx.update(users).set({ adminRole: role }).where(eq(users.id, id))));
    await as(u.id, "admin");
    expect((await reload(u.id)).adminRole).toBe("admin");
    expect(await code(as(boss.id, null))).toBe("TLV01");
  });
});

describe("personal details", () => {
  it("are the person's own to change until our team has checked them", async () => {
    const u = await createUser({ isStudent: true, unverified: true, name: "Ada Obi" });
    await savePersonal(u.id, { fullName: "Ada  Ngozi Obi", displayName: "Ada", dateOfBirth: "2000-02-03" });
    expect(await reload(u.id)).toMatchObject({ fullName: "Ada Ngozi Obi", displayName: "Ada" });
    expect(await dobOf(u.id)).toBe("2000-02-03");
    // One record, however often it is saved.
    await savePersonal(u.id, { fullName: "Ada Obi", displayName: "Ada", dateOfBirth: "2000-02-04" });
    expect(await db.$count(learners, eq(learners.userId, u.id))).toBe(1);
  });

  it("refuses someone under 18 an account of their own", async () => {
    const u = await createUser({ isStudent: true, unverified: true });
    const young = `${new Date().getUTCFullYear() - 12}-01-01`;
    await expect(savePersonal(u.id, { fullName: "Kid Name", displayName: "Kid", dateOfBirth: young })).rejects.toThrow(/18 and over/);
    expect((await reload(u.id)).fullName).not.toBe("Kid Name");
  });

  it("go through a review once checked, and the verification never changes", async () => {
    const u = await createUser({ roles: ["student"], name: "Ada Obi" });
    const reviewer: AdminActor = { id: (await createUser({ adminRole: "verification" })).id, adminRole: "verification" };
    const before = await db.select().from(verificationProfiles).where(eq(verificationProfiles.userId, u.id));
    // Adding a missing date of birth is not a correction.
    await savePersonal(u.id, { fullName: "Ada Obi", displayName: "Adaeze", dateOfBirth: "2000-02-03" });
    await expect(savePersonal(u.id, { fullName: "Ada Eze", displayName: "Ada", dateOfBirth: "2000-02-03" })).rejects.toThrow(/after a review/);
    await expect(savePersonal(u.id, { fullName: "Ada Obi", displayName: "Ada", dateOfBirth: "1999-02-03" })).rejects.toThrow(/after a review/);
    await expect(saveSelfLearner(u.id, { fullName: "Ada Obi", dateOfBirth: "1999-02-03" })).rejects.toThrow(/Profile page/);

    await askIdentityChange(u.id, { fullName: "Ada Eze", dateOfBirth: "2000-02-03", reason: "I got married this year" });
    await askIdentityChange(u.id, { fullName: "Ada Eze", dateOfBirth: "2000-02-13", reason: "Also a wrong day was typed" });
    expect((await reload(u.id)).fullName).toBe("Ada Obi");
    const list = await listIdentityChanges(reviewer);
    expect(list.map((x) => x.r.details)).toEqual([{ fullName: "Ada Eze", dateOfBirth: "2000-02-13" }]);

    await expect(decideIdentityChange({ id: u.id, adminRole: "analyst" }, list[0].r.id, true, "")).rejects.toThrow(/permission/);
    await expect(decideIdentityChange({ id: u.id, adminRole: "super" }, list[0].r.id, true, "")).rejects.toThrow(/Someone else/);
    await decideIdentityChange(reviewer, list[0].r.id, true, "");
    expect((await reload(u.id)).fullName).toBe("Ada Eze");
    expect(await dobOf(u.id)).toBe("2000-02-13");
    expect(await db.select().from(verificationProfiles).where(eq(verificationProfiles.userId, u.id))).toEqual(before);
    await expect(decideIdentityChange(reviewer, list[0].r.id, false, "too late now")).rejects.toThrow(/already/);
  });

  it("stay the same when the correction is declined, with the reason kept", async () => {
    const u = await createUser({ roles: ["student"], name: "Ada Obi" });
    const reviewer: AdminActor = { id: (await createUser({ adminRole: "verification" })).id, adminRole: "verification" };
    await askIdentityChange(u.id, { fullName: "Someone Else", dateOfBirth: null, reason: "Please change my name" });
    const r = (await openRequest(u.id, "identity_change"))!;
    await expect(decideIdentityChange(reviewer, r.id, false, "")).rejects.toThrow(/Say why/);
    await decideIdentityChange(reviewer, r.id, false, "Send us a marriage certificate");
    expect((await reload(u.id)).fullName).toBe("Ada Obi");
    expect(await db.query.accountRequests.findFirst({ where: eq(accountRequests.id, r.id) })).toMatchObject({ status: "declined", decisionNote: "Send us a marriage certificate", handledBy: reviewer.id });
  });
});

describe("changing the sign-in email", () => {
  const ready = async () => {
    const u = await createUser({ isStudent: true });
    await db.update(users).set({ passwordHash: await hashPassword("Passw0rd123") }).where(eq(users.id, u.id));
    return reload(u.id);
  };
  const tokenIn = (link?: string) => new URL(link!).searchParams.get("token")!;

  it("needs the password, and changes nothing until the link is opened", async () => {
    const u = await ready();
    await expect(startEmailChange(u, "new@test.local", "wrong")).rejects.toThrow(/password/);
    await startEmailChange(u, "new@test.local", "Passw0rd123");
    expect(await reload(u.id)).toMatchObject({ email: u.email, pendingEmail: "new@test.local" });
    expect(sent.map((m) => m.to)).toEqual(["new@test.local"]);
    const old = await issueOneTimeToken(u.id, "reset_password", 30);
    expect(old).toBeTruthy();
    expect(await confirmEmailChange(tokenIn(sent[0].debugLink))).toMatchObject({ ok: true });
    expect(await reload(u.id)).toMatchObject({ email: "new@test.local", pendingEmail: null });
    // The old address is told, reset links sent to it stop working, and the link works once.
    expect(sent[1]).toMatchObject({ to: u.email });
    expect(await db.$count(oneTimeTokens, and(eq(oneTimeTokens.userId, u.id), eq(oneTimeTokens.purpose, "reset_password")))).toBe(1);
    expect((await db.query.oneTimeTokens.findFirst({ where: eq(oneTimeTokens.purpose, "reset_password") }))?.usedAt).not.toBeNull();
    expect(await confirmEmailChange(tokenIn(sent[0].debugLink))).toMatchObject({ ok: false });
    expect(await db.$count(auditLogs, eq(auditLogs.action, "account.email_changed"))).toBe(1);
  });

  it("cannot take an address somebody else has, even if they took it in between", async () => {
    const u = await ready();
    const other = await createUser({ email: "taken@test.local" });
    await expect(startEmailChange(u, "taken@test.local", "Passw0rd123")).rejects.toThrow(/already uses/);
    await startEmailChange(u, "race@test.local", "Passw0rd123");
    await db.update(users).set({ email: "Race@test.local" }).where(eq(users.id, other.id));
    expect(await confirmEmailChange(tokenIn(sent[0].debugLink))).toMatchObject({ ok: false });
    expect((await reload(u.id)).email).toBe(u.email);
  });

  it("can be cancelled, and only the newest link works", async () => {
    const u = await ready();
    await startEmailChange(u, "one@test.local", "Passw0rd123");
    await startEmailChange(u, "two@test.local", "Passw0rd123");
    expect(await confirmEmailChange(tokenIn(sent[0].debugLink))).toMatchObject({ ok: false });
    await cancelEmailChange(u.id);
    expect(await confirmEmailChange(tokenIn(sent[1].debugLink))).toMatchObject({ ok: false });
    expect(await reload(u.id)).toMatchObject({ email: u.email, pendingEmail: null });
  });
});

describe("profile completion", () => {
  it("counts what is filled in and never makes anyone verified", async () => {
    const u = await createUser({ isStudent: true, unverified: true });
    const first = await profileCompletion(await reload(u.id));
    expect(first.percent).toBeGreaterThan(0);
    expect(first.missing.map((m) => m.group)).toContain("Photo");
    await savePersonal(u.id, { fullName: "Ada Obi", displayName: "Ada", dateOfBirth: "2000-01-01" });
    await saveSelfLearner(u.id, { fullName: "Ada Obi", dateOfBirth: "2000-01-01", institution: "UNIBEN" });
    await db.update(users).set({ avatarUrl: "/x" }).where(eq(users.id, u.id));
    const next = await profileCompletion(await reload(u.id));
    expect(next.percent).toBeGreaterThan(first.percent);
    expect(next.missing.map((m) => m.group)).toContain("Verification");
    expect(await db.$count(verificationProfiles, and(eq(verificationProfiles.userId, u.id), eq(verificationProfiles.status, "approved")))).toBe(0);
  });
  it("asks each role for its own things", async () => {
    const labels = async (u: { id: string }) => (await profileCompletion(await reload(u.id))).steps.map((s) => s.label);
    const tutor = await labels(await createUser({ roles: ["tutor"] }));
    expect(tutor).toContain("Add a qualification");
    expect(tutor).not.toContain("Say what you are studying");
    const g = await createUser({ isStudent: true });
    await db.update(users).set({ isGuardian: true }).where(eq(users.id, g.id));
    expect(await labels(g)).toContain("Add a child or ward");
    const admin = await labels(await createUser({ adminRole: "support" }));
    expect(admin).not.toContain("Send your verification");
  });
});
