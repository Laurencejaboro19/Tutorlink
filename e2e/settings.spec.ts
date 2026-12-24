import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import "./env";
import { currentCounter, totpAt } from "../src/lib/totp";
import { PASSWORD, emailOf } from "./accounts";
import { as, DESKTOP, expectNoSidewaysScroll, PHONE, TABLET } from "./helpers";
import { SETTINGS_NAV } from "../src/lib/settings-nav";

test("every part of Settings opens for every role, at every size", async ({ browser }) => {
  test.setTimeout(90_000);
  const runs = [["student", { width: 320, height: 640 }], ["guardian", PHONE], ["tutor", TABLET], ["everything", DESKTOP], ["support", { width: 740, height: 360 }]] as const;
  await Promise.all(
    runs.map(async ([role, size]) => {
      const { page, context } = await as(browser, role, size);
      await page.goto("/settings");
      for (const { href, label } of SETTINGS_NAV) await expect(page.getByRole("main").getByRole("link", { name: new RegExp(`^${label}`) }), href).toBeVisible();
      for (const { href, label } of SETTINGS_NAV) {
        const r = await page.goto(href);
        expect(r!.status(), href).toBe(200);
        await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
        await expectNoSidewaysScroll(page);
      }
      await context.close();
    }),
  );
});

test("old links to the account page still land in the right place", async ({ browser }) => {
  const { page } = await as(browser, "student");
  for (const [from, to] of [["/account", "/settings"], ["/account#notifications", "/settings/notifications"], ["/account#newsletter", "/settings/notifications#newsletter"], ["/account/roles", "/settings/account#roles"]]) {
    await page.goto("about:blank");
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`${to}$`));
  }
});

test("the theme is kept on the account and follows to a new device", async ({ browser }) => {
  const { page } = await as(browser, "both", PHONE);
  await page.goto("/settings/appearance");
  const main = page.getByRole("main");
  await main.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.waitForLoadState("networkidle");
  const other = await as(browser, "both", DESKTOP, "-2");
  await other.page.goto("/settings/appearance");
  await expect(other.page.locator("html")).toHaveClass(/dark/);
  await expect(other.page.getByRole("main").getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("notification choices are kept, and the essential ones cannot be changed", async ({ browser }) => {
  const { page } = await as(browser, "student", PHONE);
  await page.goto("/settings/notifications");
  await expect(page.getByLabel("Email: Payments, refunds and payouts")).toBeDisabled();
  await expect(page.getByLabel("App: Security and account access")).toBeDisabled();
  await page.getByLabel("App: Rewards and achievements").uncheck();
  await page.getByLabel("Email: Session reminders").uncheck();
  await page.getByLabel("Email: Messages").check();
  await page.getByRole("button", { name: "Save notifications" }).click();
  await expect(page.getByText("Notification preferences saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("App: Rewards and achievements")).not.toBeChecked();
  await expect(page.getByLabel("Email: Session reminders")).not.toBeChecked();
  await expect(page.getByLabel("Email: Messages")).toBeChecked();
  await expect(page.getByLabel("Email: Booking updates")).toBeChecked();
  await expect(page.getByLabel("Email: Payments, refunds and payouts")).toBeChecked();
});

test("the time zone and formats show up across the app", async ({ browser }) => {
  const { page } = await as(browser, "tutor");
  await page.goto("/settings/region");
  await page.getByLabel("Time zone").selectOption("Asia/Dubai");
  await page.getByLabel("Dates").selectOption("iso");
  await page.getByLabel("Times").selectOption("12");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Dates and times now follow this.")).toBeVisible();
  await page.goto("/settings/security");
  await expect(page.getByText(/Last used \d{4}-\d\d-\d\d, \d{1,2}:\d\d\s[ap]m (GMT\+4|GST)/).first()).toBeVisible();
  await page.goto("/settings/region");
  await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Dubai");
});

test("privacy choices are kept, and the photo closes to strangers", async ({ browser }) => {
  const { page } = await as(browser, "both", PHONE, "-3");
  await page.goto("/profile");
  await page.locator("#photo input[type=file]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: await page.screenshot() });
  await page.getByRole("dialog", { name: "Position your photo" }).getByRole("button", { name: "Save photo" }).click();
  await expect(page.getByText("Profile photo updated.")).toBeVisible();
  const src = (await page.locator('#photo img[src^="/api/images/"]').getAttribute("src"))!;
  const visitor = await as(browser, null);
  expect((await visitor.page.request.get(src)).status()).toBe(200);
  await page.goto("/settings/privacy");
  await page.getByLabel("Only people I have a session or a chat with").check();
  await page.getByRole("button", { name: "Save privacy" }).click();
  await expect(page.getByText("Your privacy choices are saved.")).toBeVisible();
  expect((await visitor.page.request.get(src)).status()).toBe(404);
  expect((await page.request.get(src)).status()).toBe(200);
  await page.reload();
  await expect(page.getByLabel("Only people I have a session or a chat with")).toBeChecked();
});

test("another device can be signed out, and is out at once", async ({ browser }) => {
  const here = await as(browser, "careful", PHONE);
  const there = await as(browser, "careful", DESKTOP, "-2");
  await there.page.goto("/dashboard");
  await expect(there.page).toHaveURL(/\/dashboard$/);
  await here.page.goto("/settings/security");
  const list = here.page.locator("#devices li");
  await expect(list).toHaveCount(4);
  await here.page.getByRole("button", { name: "Sign out all other devices" }).click();
  await expect(list).toHaveCount(1);
  await there.page.goto("/dashboard");
  await expect(there.page).toHaveURL(/\/login/);
  await here.page.goto("/dashboard");
  await expect(here.page).toHaveURL(/\/dashboard$/);
});

test("two-step sign-in, once on, is really asked for", async ({ browser }) => {
  const me = await as(browser, "pauser", PHONE, "-2");
  await me.page.goto("/settings/security");
  await me.page.getByRole("link", { name: "Turn it on" }).click();
  await me.page.getByRole("button", { name: "Start setup" }).click();
  const key = (await me.page.locator("code").first().innerText()).replace(/\s/g, "");
  await me.page.getByLabel("6-digit code").fill(totpAt(key, currentCounter()));
  await me.page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
  await expect(me.page.getByText("Save these recovery codes now.")).toBeVisible();
  // A device that was already signed in has to give a code before it can go on.
  const old = await as(browser, "pauser", DESKTOP, "-3");
  await old.page.goto("/dashboard/bookings");
  await expect(old.page).toHaveURL(/\/security\/two-step\?next=/);
  await old.page.goto("/dashboard");
  await expect(old.page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  expect((await old.page.request.get("/profile", { maxRedirects: 0 })).status()).toBe(307);
});

test("a copy of my data downloads as a file, only with the password", async ({ browser }) => {
  const { page } = await as(browser, "guardian", PHONE, "-3");
  await page.goto("/settings/account");
  await page.locator("#data-password").fill("wrong-password1");
  await page.getByRole("button", { name: "Download my data" }).click();
  await expect(page.getByText("Your password is not correct.")).toBeVisible();
  await page.locator("#data-password").fill(PASSWORD);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download my data" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^tutorlink-my-data-.*\.json$/);
  const data = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(data.account.fullName).toBe("Grace Guardian");
});

test("deleting takes three deliberate steps, and signing in brings the account back", async ({ browser }) => {
  const { page } = await as(browser, "leaver", PHONE);
  await page.goto("/settings/account");
  const close = page.locator("#close");
  const button = close.getByRole("button", { name: "Delete my account" });
  await close.locator("#close-password").fill(PASSWORD);
  await button.click();
  await expect(close.getByText("Tick the box to show you have read this").first()).toBeVisible();
  await close.locator("#close-password").fill(PASSWORD);
  await close.getByLabel("I have read what I will lose.").check();
  await close.getByLabel("Type DELETE to confirm").fill("no");
  await button.click();
  await expect(close.getByRole("alert").filter({ hasText: "Type DELETE" })).toBeVisible();
  await close.locator("#close-password").fill(PASSWORD);
  await close.getByLabel("I have read what I will lose.").check();
  await close.getByLabel("Type DELETE to confirm").fill("DELETE");
  await button.click();
  await expect(page).toHaveURL(/\/login\?left=deleted/);
  await expect(page.getByText("Your account is closed")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(emailOf("leaver"));
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/notifications");
  await expect(page.getByText("New sign-in to your account").first()).toBeVisible();
});

test("help answers open, and a problem report starts on the right topic", async ({ browser }) => {
  const { page } = await as(browser, "student", PHONE, "-4");
  await page.goto("/help");
  await page.getByText("What if I cancel?").click();
  await expect(page.getByText(/Cancel 24 hours or more before the start/)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("main").getByRole("link", { name: /Report a problem/ }).click();
  await expect(page.getByLabel("What is it about?")).toHaveValue("technical");
  await page.getByLabel("Subject").fill("The page is blank");
  await page.getByLabel("Tell us what happened").fill("I opened my library and saw nothing.");
  await page.getByRole("button", { name: "Send to support" }).click();
  await expect(page.getByRole("heading", { name: "The page is blank" })).toBeVisible();
});
