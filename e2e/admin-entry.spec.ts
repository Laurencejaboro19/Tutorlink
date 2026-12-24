import { expect, test } from "@playwright/test";
import "./env";
import { totpAt, currentCounter } from "../src/lib/totp";
import { PASSWORD, TOTP_SECRET, emailOf } from "./accounts";
import { as, expectNoSidewaysScroll, openMenu, PHONE } from "./helpers";
import type { Page } from "@playwright/test";

async function signIn(page: Page, email: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a Super Admin signs in, gives a code and lands on the command centre", async ({ browser }) => {
  const { page } = await as(browser, null);
  await page.goto("/login");
  await signIn(page, emailOf("everything"));
  await expect(page).toHaveURL(/\/security\/two-step\?next=%2Fadmin%2Fcommand/);
  await page.getByLabel("Code").fill(totpAt(TOTP_SECRET, currentCounter()));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin\/command$/);
});

test("signing in leads back to the admin page that was asked for", async ({ browser }) => {
  const { page } = await as(browser, null);
  await page.goto("/admin/users?q=ada");
  await expect(page).toHaveURL("/login?next=%2Fadmin%2Fusers%3Fq%3Dada");
  await signIn(page, emailOf("admin"));
  await expect(page).toHaveURL(/two-step\?next=%2Fadmin%2Fusers%3Fq%3Dada/);
  await page.getByLabel("Code").fill(totpAt(TOTP_SECRET, currentCounter()));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL("/admin/users?q=ada");
});

test("students and tutors still land on their own dashboards", async ({ browser }) => {
  for (const [role, url] of [["student", /\/dashboard$/], ["tutor", /\/tutor$/]] as const) {
    const { page, context } = await as(browser, null);
    await page.goto("/login");
    await signIn(page, emailOf(role));
    await expect(page).toHaveURL(url);
    await context.close();
  }
});

test("an invited admin goes straight to Admin without choosing student or tutor", async ({ browser }) => {
  const { page } = await as(browser, null);
  await page.goto("/login");
  await signIn(page, "invited@e2e.local");
  await expect(page).toHaveURL(/\/security\/two-step\?setup=1&next=%2Fadmin$/);
  await expect(page.getByText("Admin accounts must use two-step sign-in")).toBeVisible();
});

test("the way into Admin and Sign out is on screen at every width", async ({ browser }) => {
  for (const width of [320, 360, 412, 600, 768, 820, 1023, 1024, 1180, 1280, 1440]) {
    const { page, context } = await as(browser, "everything", { width, height: 800 });
    await page.goto("/dashboard");
    await expectNoSidewaysScroll(page);
    const header = page.locator("header");
    if (width < 1024) {
      await expect(header.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
      await openMenu(page);
    } else {
      await expect(header.getByRole("button", { name: "Administration" })).toBeVisible();
      await header.getByRole("button", { name: /Your account/ }).click();
    }
    await expect(page.getByRole("button", { name: "Sign out" }).filter({ visible: true })).toHaveCount(1);
    await context.close();
  }
});

test("a student sees no Admin link and cannot open an admin page", async ({ browser }) => {
  const { page } = await as(browser, "student", PHONE);
  await page.goto("/dashboard");
  const menu = await openMenu(page);
  await expect(menu.getByText("Admin")).toHaveCount(0);
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/dashboard$/);
});
