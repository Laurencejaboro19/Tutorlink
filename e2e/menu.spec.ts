import { expect, test } from "@playwright/test";
import { as, expectNoSidewaysScroll, openMenu, PHONE, TABLET } from "./helpers";

for (const [name, size] of [["phone", PHONE], ["small phone", { width: 320, height: 568 }], ["phone on its side", { width: 740, height: 360 }], ["tablet", TABLET]] as const) {
  test(`the menu fills the screen and works on a ${name}`, async ({ browser }) => {
    const { page } = await as(browser, "both", size);
    await page.goto("/dashboard");
    const menu = await openMenu(page);
    const box = (await menu.boundingBox())!;
    expect(box.height).toBeGreaterThan(size.height - 2);
    expect(box.x + box.width).toBeCloseTo(size.width, 0);
    await expect(menu.getByRole("button", { name: "Close menu" })).toBeInViewport();
    await expect(menu.getByRole("button", { name: "Sign out" })).toBeInViewport();
    await expectNoSidewaysScroll(page);
  });
}

test("the menu closes with the button, Escape, a tap outside, and after choosing a page", async ({ browser }) => {
  const { page } = await as(browser, "student", PHONE);
  await page.goto("/dashboard");
  let menu = await openMenu(page);
  await menu.getByRole("button", { name: "Close menu" }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();

  menu = await openMenu(page);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  menu = await openMenu(page);
  await page.mouse.click(10, 400);
  await expect(menu).toBeHidden();

  menu = await openMenu(page);
  await menu.getByRole("button", { name: "Communication" }).click();
  await menu.getByRole("link", { name: "Messages" }).click();
  await expect(page).toHaveURL(/\/messages$/);
  await expect(menu).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe("hidden");
});

test("the page behind cannot scroll or take focus while the menu is open", async ({ browser }) => {
  const { page } = await as(browser, "both", PHONE);
  await page.goto("/dashboard");
  const menu = await openMenu(page);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe("hidden");
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const outside = await menu.evaluate((m) => document.activeElement !== document.body && !m.contains(document.activeElement));
    expect(outside).toBe(false);
  }
});

test("every page in the drawer can be reached and opens without an error, for each role", async ({ browser }) => {
  test.setTimeout(90_000);
  for (const role of ["student", "guardian", "tutor", "support", "super"] as const) {
    const { page, context } = await as(browser, role, PHONE);
    await page.goto("/notifications");
    const menu = await openMenu(page);
    const hrefs = await menu.locator("nav a").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    expect(hrefs.length, role).toBeGreaterThan(5);
    await Promise.all(
      [...new Set(hrefs)].map(async (href) => {
        const r = await context.request.get(href, { maxRedirects: 0 });
        expect([r.status(), r.headers().location], `${role} ${href}`).toEqual([200, undefined]);
      }),
    );
    await context.close();
  }
});

test("groups open and close and the current page is marked", async ({ browser }) => {
  const { page } = await as(browser, "both", PHONE);
  await page.goto("/tutor/earnings");
  const menu = await openMenu(page);
  await expect(menu.getByRole("link", { name: "Earnings" })).toHaveAttribute("aria-current", "page");
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
  const group = menu.getByRole("button", { name: "Teaching" });
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await group.click();
  await expect(menu.getByRole("link", { name: "Earnings" })).toBeHidden();
});

test("a signed-out visitor gets a working menu too", async ({ browser }) => {
  const { page } = await as(browser, null, PHONE);
  await page.goto("/");
  const menu = await openMenu(page);
  await menu.getByRole("link", { name: "Find tutors" }).click();
  await expect(page).toHaveURL(/\/tutors$/);
});
