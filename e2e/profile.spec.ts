import { expect, test } from "@playwright/test";
import { PASSWORD } from "./accounts";
import { as, DESKTOP, expectNoSidewaysScroll, PHONE } from "./helpers";

test("the profile opens for every role, on a phone and a computer, with its own section", async ({ browser }) => {
  const own = { student: "Learning details", guardian: "Children and wards", tutor: "Teaching details", support: "Admin access", super: "Admin access" } as const;
  for (const role of Object.keys(own) as (keyof typeof own)[]) {
    for (const size of [PHONE, DESKTOP]) {
      const { page, context } = await as(browser, role, size);
      await page.goto("/profile");
      await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
      await expect(page.getByRole("heading", { name: own[role] })).toBeVisible();
      await expect(page.getByRole("progressbar", { name: "Profile completion" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await context.close();
    }
  }
});

test("a photo can be added, moved, zoomed, saved, changed and removed", async ({ browser }) => {
  const { page } = await as(browser, "both", PHONE);
  await page.goto("/profile");
  const picture = await page.screenshot(); // any real PNG will do
  const photo = page.locator("#photo");
  await photo.locator("input[type=file]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: picture });
  const crop = page.getByRole("dialog", { name: "Position your photo" });
  await expect(crop).toBeVisible();
  const img = crop.locator("img");
  const start = await img.getAttribute("style");
  await crop.getByRole("slider", { name: "Zoom" }).fill("2");
  await crop.getByRole("application").focus();
  await page.keyboard.press("ArrowLeft");
  const box = (await crop.getByRole("application").boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 120, { steps: 4 });
  await page.mouse.up();
  expect(await img.getAttribute("style")).not.toBe(start);
  await crop.getByRole("button", { name: "Save photo" }).click();
  await expect(photo.getByText("Profile photo updated.")).toBeVisible();
  const saved = photo.locator('img[src^="/api/images/"]');
  await expect(saved).toBeVisible();
  const r = await page.request.get((await saved.getAttribute("src"))!);
  expect([r.status(), r.headers()["content-type"]]).toEqual([200, "image/jpeg"]);
  await photo.getByRole("button", { name: "Remove" }).click();
  await photo.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(photo.getByText("Profile photo removed.")).toBeVisible();
  await expect(saved).toHaveCount(0);
});

test("a file that is not a photo is refused in plain words", async ({ browser }) => {
  const { page } = await as(browser, "tutor");
  await page.goto("/profile");
  await page.locator("#photo input[type=file]").setInputFiles({ name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await expect(page.getByText("Choose a JPG, PNG or WebP photo.")).toBeVisible();
});

test("a checked name is corrected through our team, and the reviewer's answer lands on the profile", async ({ browser }) => {
  const { page } = await as(browser, "student", PHONE);
  await page.goto("/profile");
  const personal = page.locator("#personal");
  await expect(personal.getByText("Our team has checked your identity")).toBeVisible();
  await personal.getByRole("button", { name: "Ask for a correction" }).click();
  await personal.getByLabel("Full name").fill("Ada Corrected");
  await personal.getByLabel("Why does this need to change?").fill("My surname was typed wrongly");
  await personal.getByRole("button", { name: "Send to our team" }).click();
  await expect(personal.getByText("A correction is waiting for our team")).toBeVisible();

  const staff = await as(browser, "admin");
  await staff.page.goto("/admin/requests");
  await expect(staff.page.getByText("Ada Corrected")).toBeVisible();
  await staff.page.getByRole("button", { name: "Approve the correction" }).click();
  await expect(staff.page.getByText("Nothing waiting")).toBeVisible();

  await page.reload();
  await expect(personal.getByText("Ada Corrected")).toBeVisible();
  await expect(page.getByText("Student: approved")).toBeVisible();
});

test("the email changes only after the new address is confirmed", async ({ browser }) => {
  const { page } = await as(browser, "guardian", PHONE, "-4");
  await page.goto("/profile");
  const contact = page.locator("#contact");
  await contact.getByRole("button", { name: "Change email" }).click();
  await contact.getByLabel("New email address").fill("guardian.new@e2e.local");
  await contact.getByLabel("Your password").fill(PASSWORD);
  await contact.getByRole("button", { name: "Send the link" }).click();
  const link = contact.getByRole("link", { name: /confirm-email\?token=/ });
  await expect(contact.getByText("You sign in with this address.")).toBeVisible();
  await expect(contact.getByText("guardian@e2e.local").first()).toBeVisible();
  await page.goto((await link.getAttribute("href"))!);
  await page.getByRole("button", { name: "Confirm this address" }).click();
  await expect(page.getByText("Your new email address is confirmed.")).toBeVisible();
  await page.goto("/profile");
  await expect(contact.getByText("guardian.new@e2e.local")).toBeVisible();
});

test("details save on their own and mistakes are explained", async ({ browser }) => {
  const { page } = await as(browser, "support", PHONE);
  await page.goto("/profile");
  const personal = page.locator("#personal");
  await personal.getByLabel("Display name").fill("S");
  await personal.getByRole("button", { name: "Save personal details" }).click();
  await expect(personal.getByText("At least 2 characters").first()).toBeVisible();
  await personal.getByLabel("Display name").fill("Sammy");
  await personal.getByLabel("Date of birth").fill("1995-05-05");
  await personal.getByRole("button", { name: "Save personal details" }).click();
  await expect(personal.getByText("Your details are saved.")).toBeVisible();
  await page.locator("#contact").getByLabel("Phone number").fill("12345");
  await page.getByRole("button", { name: "Save phone number" }).click();
  await expect(page.getByText("Enter a valid Nigerian phone number").first()).toBeVisible();
  await page.reload();
  await expect(personal.getByLabel("Display name")).toHaveValue("Sammy");
  await expect(personal.getByLabel("Date of birth")).toHaveValue("1995-05-05");
});
