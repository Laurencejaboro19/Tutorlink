import { expect, test } from "@playwright/test";
import { as, DESKTOP, openMenu, PHONE } from "./helpers";

test("signing out asks first, and Stay changes nothing", async ({ browser }) => {
  const { page } = await as(browser, "student", PHONE);
  await page.goto("/dashboard");
  const menu = await openMenu(page);
  await menu.getByRole("button", { name: "Sign out" }).click();
  const ask = page.getByRole("dialog", { name: "Sign out?" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Stay" }).click();
  await expect(ask).toBeHidden();
  await expect(menu).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("signing out on a phone ends this session only, and Back shows nothing private", async ({ browser }) => {
  const here = await as(browser, "tutor", PHONE, "-2");
  const other = await as(browser, "tutor", DESKTOP, "-3");
  await here.page.goto("/tutor");
  await here.page.goto("/tutor/earnings");
  const menu = await openMenu(here.page);
  await menu.getByRole("button", { name: "Sign out" }).click();
  await here.page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out" }).click();
  await expect(here.page).toHaveURL(/\/login\?out=1$/);
  await expect(here.page.getByText("You are signed out on this device.")).toBeVisible();
  await here.page.goBack();
  await expect(here.page).toHaveURL(/\/login/);
  await here.page.goto("/tutor/earnings");
  await expect(here.page).toHaveURL(/\/login\?next=%2Ftutor%2Fearnings$/);
  // The same person's other device is untouched.
  await other.page.goto("/tutor/earnings");
  await expect(other.page).toHaveURL(/\/tutor\/earnings$/);
});

test("signing out on a computer also clears the person's other tabs", async ({ browser }) => {
  const { page, context } = await as(browser, "both", DESKTOP, "-2");
  const second = await context.newPage();
  await second.goto("/dashboard/credits");
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /Your account/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\?out=1$/);
  await expect(second).toHaveURL(/\/login\?out=1$/);
});

test("a failed sign-out says so, keeps the person signed in, and never sends the request twice", async ({ browser }) => {
  const { page } = await as(browser, "student", PHONE, "-4");
  await page.goto("/dashboard");
  let sent = 0;
  await page.route("**/dashboard", (route) => (route.request().method() === "POST" ? (sent++, setTimeout(() => void route.abort(), 400)) : route.continue()));
  await (await openMenu(page)).getByRole("button", { name: "Sign out" }).click();
  const ask = page.getByRole("dialog", { name: "Sign out?" });
  const go = ask.getByRole("button", { name: "Sign out" });
  await go.dblclick({ force: true });
  await expect(ask.getByText("We could not sign you out")).toBeVisible();
  expect(sent).toBe(1);
  await page.unroute("**/dashboard");
  await go.click();
  await expect(page).toHaveURL(/\/login\?out=1$/);
});
