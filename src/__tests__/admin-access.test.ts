import { and, eq } from "drizzle-orm";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { acceptInvite, finishAdminSetup } from "@/db/invites";
import { adminInvites, users } from "@/db/schema";
import { homeHref } from "@/lib/brand";
import { activeHref } from "@/lib/nav-active";
import { ADMIN_ROLES } from "@/lib/permissions";
import { removeUser, setAdminRole, type AdminActor } from "@/server/admin";
import { createUser, truncateAll } from "./setup";

const actor = (u: { id: string }): AdminActor => ({ id: u.id, adminRole: "super" });

describe("where people land", () => {
  const none = { isStudent: false, isTutor: false, adminRole: null };
  it("sends every admin to Admin, whatever else the account can do", () => {
    for (const role of ADMIN_ROLES) {
      const to = role === "super" ? "/admin/command" : "/admin";
      expect(homeHref({ ...none, adminRole: role })).toBe(to);
      expect(homeHref({ isStudent: true, isTutor: true, adminRole: role })).toBe(to);
    }
  });
  it("leaves students, tutors and visitors where they were", () => {
    expect(homeHref({ ...none, isStudent: true, isTutor: true })).toBe("/dashboard");
    expect(homeHref({ ...none, isTutor: true })).toBe("/tutor");
    expect(homeHref(null)).toBe("/");
  });
  it("marks one menu entry, the closest one", () => {
    const items = [{ href: "/admin", exact: true }, { href: "/admin/verification" }, { href: "/admin/verification/rules" }];
    expect(activeHref("/admin/verification/rules", items)).toBe("/admin/verification/rules");
    expect(activeHref("/admin/verification/abc", items)).toBe("/admin/verification");
    expect(activeHref("/admin/users", items)).toBeNull();
  });
});

describe("admin pages", () => {
  const root = path.resolve(__dirname, "../app/(admin)/admin");
  const pages = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("page.tsx"));
  it("each name the permission they need, apart from the shared overview", () => {
    expect(pages.length).toBeGreaterThanOrEqual(61);
    const open = pages.filter((f) => !/requireAdmin\((?:"|\[")/.test(readFileSync(path.join(root, f), "utf8")));
    expect(open).toEqual(["page.tsx"]);
  });
});

describe("new admins", () => {
  beforeEach(truncateAll);

  it("skip the student or tutor choice when they only work on the team", async () => {
    const u = await createUser({});
    await db.update(users).set({ onboardingStep: "location", isStudent: false, isTutor: false }).where(eq(users.id, u.id));
    await db.insert(adminInvites).values({ email: u.email.toLowerCase(), role: "support", source: "setup", expiresAt: new Date(Date.now() + 86_400_000) });
    await db.transaction((tx) => acceptInvite(tx, u.id));
    await finishAdminSetup(db, u.id);
    expect(await db.query.users.findFirst({ where: eq(users.id, u.id) })).toMatchObject({ onboardingStep: "complete", adminRole: "support", isStudent: false, isTutor: false });
  });

  it("still finish setup when they also learn or teach, and nobody else skips it", async () => {
    const learner = await createUser({ isStudent: true, adminRole: "support" });
    const plain = await createUser({});
    for (const u of [learner, plain]) await db.update(users).set({ onboardingStep: "profile", ...(u === plain ? { isStudent: false } : {}) }).where(eq(users.id, u.id));
    for (const u of [learner, plain]) await finishAdminSetup(db, u.id);
    for (const u of [learner, plain]) expect((await db.query.users.findFirst({ where: eq(users.id, u.id) }))?.onboardingStep).toBe("profile");
  });
});

describe("the last Super Admin", () => {
  beforeEach(truncateAll);
  const supers = () => db.$count(users, and(eq(users.adminRole, "super"), eq(users.status, "active")));

  it("cannot be demoted or removed, even when two leave at the same moment", async () => {
    const a = await createUser({ adminRole: "super" });
    const b = await createUser({ adminRole: "super" });
    const out = await Promise.allSettled([setAdminRole(actor(a), b.id, "admin"), setAdminRole(actor(b), a.id, "admin")]);
    expect(out.filter((o) => o.status === "fulfilled").length).toBe(1);
    expect(await supers()).toBe(1);
    const left = (await db.query.users.findFirst({ where: eq(users.adminRole, "super") }))!;
    await expect(removeUser(actor(await createUser({})), left.id, "testing the last one")).rejects.toThrow(/only Super Admin/);
    expect(await supers()).toBe(1);
  });

  it("does not count a suspended Super Admin as cover", async () => {
    const a = await createUser({ adminRole: "super" });
    const b = await createUser({ adminRole: "super" });
    await db.update(users).set({ status: "suspended" }).where(eq(users.id, a.id));
    await expect(setAdminRole(actor(a), b.id, null)).rejects.toThrow(/only Super Admin/);
  });
});
