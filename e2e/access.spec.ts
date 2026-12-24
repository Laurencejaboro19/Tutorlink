import { expect, request, test } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { E2E_ENV } from "./env";
import { ACCOUNTS, tokenOf, type Role } from "./accounts";
import { effectivePermissions, type AdminRole, type Permission } from "../src/lib/permissions";

/** Every admin page, tried by everyone. What a page needs is read from the page itself. */
const root = "src/app/(admin)/admin";
const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith("page.tsx"))
  .map((f) => {
    const need = readFileSync(`${root}/${f}`, "utf8").match(/requireAdmin\(([^)]*)\)/)?.[1] ?? "";
    return { url: ("/admin/" + f.replace(/\/?page\.tsx$/, "")).replace(/\/$/, "").replace(/\[[^\]]+\]/g, "00000000-0000-4000-8000-000000000000"), need: [...need.matchAll(/"([^"]+)"/g)].map((m) => m[1] as Permission) };
  });

for (const role of [null, "student", "guardian", "tutor", "analyst", "support", "admin", "super"] as (Role | null)[]) {
  test(`admin pages as ${role ?? "a visitor"}`, async () => {
    const api = await request.newContext({ baseURL: E2E_ENV.NEXT_PUBLIC_APP_URL, extraHTTPHeaders: role ? { cookie: `tl_session=${tokenOf(role)}` } : {} });
    const adminRole = (role && ACCOUNTS[role].admin) as AdminRole | undefined;
    const perms = effectivePermissions(adminRole);
    await Promise.all(
      pages.map(async ({ url, need }) => {
        const r = await api.get(url, { maxRedirects: 0 });
        const to = r.headers().location ?? "";
        if (!role) return expect([r.status(), to], url).toEqual([307, `/login?next=${encodeURIComponent(url)}`]);
        if (!adminRole) return expect([r.status(), to], url).toEqual([307, role === "tutor" ? "/tutor" : "/dashboard"]);
        if (need.length && !need.some((p) => perms.has(p))) return expect([r.status(), to], url).toEqual([307, "/admin?denied=1"]);
        // Allowed: the page opens (or says "not found" for the made-up id).
        expect([200, 404], `${url} gave ${r.status()} ${to}`).toContain(r.status());
        if (r.status() === 404) expect(url).toContain("00000000");
      }),
    );
    await api.dispose();
  });
}
