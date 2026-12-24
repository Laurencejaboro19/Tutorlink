import { expect, test } from "@playwright/test";
import type { Role } from "./accounts";
import { as, expectNoSidewaysScroll } from "./helpers";

/** The phones, tablets and computers people really use, both ways up. */
const SCREENS = {
  "small Android": [320, 640],
  "common Android": [360, 800],
  "large Android": [412, 915],
  "small Android on its side": [640, 320],
  "large Android on its side": [915, 412],
  tablet: [820, 1180],
  "tablet on its side": [1180, 820],
  laptop: [1366, 768],
  "large computer": [1920, 1080],
} as const;

const PAGES: [Role | null, string[]][] = [
  [null, ["/", "/tutors", "/materials", "/challenges", "/pricing", "/help", "/login", "/register"]],
  ["student", ["/dashboard", "/dashboard/bookings", "/dashboard/365", "/dashboard/achievements", "/dashboard/games", "/dashboard/credits", "/messages", "/notifications", "/verify", "/library", "/profile", "/settings"]],
  ["guardian", ["/dashboard", "/dashboard/learners"]],
  ["tutor", ["/tutor", "/tutor/packages", "/tutor/availability", "/tutor/bookings", "/tutor/earnings", "/tutor/profile", "/tutor/marketplace", "/tutor/subscription"]],
  ["support", ["/admin", "/admin/support"]],
  ["super", ["/admin/command", "/admin/users", "/admin/admins", "/admin/verification", "/admin/payments", "/admin/bookings", "/admin/audit", "/admin/settings", "/admin/requests"]],
];

for (const [name, [width, height]] of Object.entries(SCREENS)) {
  test(`every main page fits a ${name} (${width}×${height})`, async ({ browser }) => {
    test.setTimeout(120_000);
    await Promise.all(
      PAGES.map(async ([role, paths]) => {
        const { page, context } = await as(browser, role, { width, height });
        for (const path of paths) {
          const r = await page.goto(path);
          expect(r!.status(), path).toBe(200);
          await expectNoSidewaysScroll(page);
          if (path === "/login" || path === "/register") continue;
          // One way to every page, always in view: the bar on a computer, the menu button below that.
          if (width >= 1024) {
            const boxes = await page.locator("header nav[aria-label=Main]").locator("a:visible, button:visible").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((b) => [b.left, b.right] as const));
            expect(boxes.length, path).toBeGreaterThan(0);
            for (let i = 1; i < boxes.length; i++) expect(boxes[i][0], `${path}: menu items overlap`).toBeGreaterThanOrEqual(boxes[i - 1][1] - 0.5);
            expect(boxes.at(-1)![1], `${path}: menu runs off the screen`).toBeLessThanOrEqual(width);
          } else await expect(page.getByRole("button", { name: "Open menu" }), path).toBeInViewport();
        }
        await context.close();
      }),
    );
  });
}
