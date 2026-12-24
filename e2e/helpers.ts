import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { E2E_ENV } from "./env";
import { tokenOf, type Role } from "./accounts";

export const PHONE = { width: 360, height: 740 };
export const TABLET = { width: 820, height: 1180 };
export const DESKTOP = { width: 1366, height: 820 };

/** A browser already signed in as this role (or signed out, with null). */
export async function as(browser: Browser, role: Role | null, viewport = DESKTOP, spare = ""): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport, baseURL: E2E_ENV.NEXT_PUBLIC_APP_URL, reducedMotion: "reduce" });
  await context.addInitScript(() => sessionStorage.setItem("tl_splash", "1"));
  if (role) await context.addCookies([{ name: "tl_session", value: tokenOf(role) + spare, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  return { context, page };
}

export async function openMenu(page: Page) {
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu).toBeVisible();
  return menu;
}

/** Nothing may push the page wider than the screen. */
export async function expectNoSidewaysScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${page.url()} is ${over}px wider than the screen`).toBeLessThanOrEqual(0);
}
