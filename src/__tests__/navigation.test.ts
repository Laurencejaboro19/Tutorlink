import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS, navGroups, PUBLIC_NAV, type NavPerson } from "@/lib/navigation";
import { ADMIN_ROLES, effectivePermissions } from "@/lib/permissions";

const app = path.resolve(__dirname, "../app");
/** Every address that has a page, with the file behind it. */
const pages = new Map(
  readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith("page.tsx"))
    .map((f) => ["/" + f.split(path.sep).filter((s) => s !== "page.tsx" && !/^\(.*\)$/.test(s)).join("/"), path.join(app, f)]),
);
const person = (p: Partial<NavPerson> = {}): NavPerson => ({ isStudent: false, isTutor: false, isGuardian: false, adminRole: null, permissions: new Set(), publishing: false, ...p });
const everyone = person({ isStudent: true, isTutor: true, isGuardian: true, adminRole: "super", permissions: effectivePermissions("super"), publishing: true });
const labels = (p: NavPerson) => navGroups(p).map((g) => g.key);
const hrefs = (p: NavPerson) => navGroups(p).flatMap((g) => g.items.map((i) => i.href));

describe("the menu", () => {
  it("only leads to pages that exist", () => {
    for (const { href } of [...navGroups(everyone).flatMap((g) => g.items), ...PUBLIC_NAV]) {
      const at = href.split(/[?#]/)[0];
      expect(pages.has(at) && existsSync(pages.get(at)!), href).toBe(true);
    }
  });

  it("asks for the same permission as the admin page behind each entry", () => {
    for (const { href, perm } of ADMIN_SECTIONS.flatMap((s) => s.items)) {
      if (href === "/publishing") continue; // publishing has its own team as well as admins
      const need = readFileSync(pages.get(href)!, "utf8").match(/requireAdmin\(([^)]*)\)/)![1];
      expect([...need.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort(), href).toEqual([...(perm ?? [])].sort());
    }
  });

  it("lists every top-level admin page", () => {
    const listed = new Set(ADMIN_SECTIONS.flatMap((s) => s.items.map((i) => i.href)));
    const top = [...pages.keys()].filter((p) => /^\/admin\/[^/[]+$/.test(p));
    expect(top.filter((p) => !listed.has(p))).toEqual([]);
  });

  it("shows each role its own groups and nobody else's", () => {
    expect(labels(person({ isStudent: true }))).toEqual(["dashboard", "learning", "communication", "engagement", "account"]);
    expect(labels(person({ isTutor: true }))).toEqual(["dashboard", "learning", "teaching", "communication", "engagement", "account"]);
    expect(labels(everyone)).toEqual(["dashboard", "learning", "teaching", "communication", "engagement", "admin", "account"]);
    expect(hrefs(person({ isStudent: true })).some((h) => h.startsWith("/admin") || h.startsWith("/tutor/"))).toBe(false);
    expect(hrefs(person({ isTutor: true })).some((h) => h.startsWith("/admin") || h.startsWith("/dashboard"))).toBe(false);
  });

  it("shows an admin only what their permissions open", () => {
    for (const role of ADMIN_ROLES) {
      const permissions = effectivePermissions(role);
      const items = navGroups(person({ adminRole: role, permissions })).find((g) => g.key === "admin")!.items.map((i) => i.href);
      expect(items.includes("/admin/admins"), role).toBe(role === "super");
      expect(items.includes("/admin/payments"), role).toBe(permissions.has("finance.payments") || permissions.has("finance.refunds") || permissions.has("finance.payouts"));
    }
    // A permission the Super Admin took away disappears from the menu too.
    const trimmed = effectivePermissions("support", [{ permission: "users.view", granted: false }]);
    expect(hrefs(person({ adminRole: "support", permissions: trimmed }))).not.toContain("/admin/users");
  });

  it("never lists an address twice in one group", () => {
    for (const g of navGroups(everyone)) expect(new Set(g.items.map((i) => i.href)).size, g.key).toBe(g.items.length);
  });
});
