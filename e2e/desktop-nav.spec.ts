import { expect, test } from "@playwright/test";
import { as, DESKTOP, expectNoSidewaysScroll } from "./helpers";

test("dropdowns open one at a time and close with Escape, a click elsewhere, or choosing a page", async ({ browser }) => {
  const { page } = await as(browser, "everything");
  await page.goto("/dashboard");
  const bar = page.getByRole("navigation", { name: "Main" });
  const learning = bar.getByRole("button", { name: "Learning" });
  const engagement = bar.getByRole("button", { name: "Engagement" });
  await learning.click();
  await expect(learning).toHaveAttribute("aria-expanded", "true");
  await expect(bar.getByRole("link", { name: "My sessions" })).toBeVisible();
  await engagement.click();
  await expect(learning).toHaveAttribute("aria-expanded", "false");
  await expect(bar.getByRole("link", { name: "TutorLink 365" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(engagement).toHaveAttribute("aria-expanded", "false");
  await expect(engagement).toBeFocused();
  await learning.click();
  await page.mouse.click(600, 780);
  await expect(learning).toHaveAttribute("aria-expanded", "false");
  await learning.click();
  await bar.getByRole("link", { name: "My sessions" }).click();
  await expect(page).toHaveURL(/\/dashboard\/bookings$/);
  await expect(learning).toHaveAttribute("aria-expanded", "false");
  await expect(learning).toHaveClass(/bg-brand-50/);
});

test("the bar works from the keyboard", async ({ browser }) => {
  const { page } = await as(browser, "student");
  await page.goto("/dashboard");
  const bar = page.getByRole("navigation", { name: "Main" });
  await bar.getByRole("button", { name: "Communication" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(bar.getByRole("link", { name: "Messages" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(bar.getByRole("link", { name: "Learners & wards" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/dashboard\/learners$/);
});

test("the full bar and the admin list fit without sideways scrolling", async ({ browser }) => {
  for (const width of [1024, 1100, 1280, 1366, 1920]) {
    const { page, context } = await as(browser, "everything", { width, height: 760 });
    await page.goto("/admin/command");
    await expectNoSidewaysScroll(page);
    const header = (await page.locator("header").boundingBox())!;
    expect(header.height).toBeLessThan(72);
    await page.getByRole("button", { name: "Administration" }).click();
    const last = page.locator("header").getByRole("link", { name: "Platform settings" });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await expectNoSidewaysScroll(page);
    await context.close();
  }
});

test("a guardian's dashboard is about their children", async ({ browser }) => {
  const { page } = await as(browser, "guardian", DESKTOP);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Your children" })).toBeVisible();
  await expect(page).toHaveTitle(/Family overview/);
  await expect(page.locator("#main").getByRole("link", { name: "Add a child", exact: true })).toBeVisible();
});
