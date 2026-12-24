import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The provider is mocked so the suite never tries to reach SMTP/Resend and can decide,
// per test, whether a deployment is configured and whether a send succeeds.
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => ({ delivered: true })),
  emailProviderConfigured: vi.fn(() => true),
  appUrl: (path = "") => `https://tutorlink.test${path}`,
}));

import { db } from "@/db";
import { notifications, users } from "@/db/schema";
import { emailProviderConfigured, sendEmail } from "@/lib/email";
import { renderNotificationEmail } from "@/lib/email-templates";
import { notify } from "@/lib/notify";
import { CATEGORIES, emailEnabledFor } from "@/lib/notification-prefs";
import { flushEmailQueue, MAX_ATTEMPTS } from "@/server/email-queue";
import { createUser, truncateAll } from "./setup";

const mockSend = vi.mocked(sendEmail);
const mockConfigured = vi.mocked(emailProviderConfigured);

const MINUTE = 60_000;

async function student(prefs?: Record<string, boolean>) {
  const u = await createUser({ roles: ["student"], name: "Ada Obi" });
  if (prefs) await db.update(users).set({ emailPrefs: prefs }).where(eq(users.id, u.id));
  return u;
}

async function rowFor(userId: string) {
  const row = await db.query.notifications.findFirst({ where: eq(notifications.userId, userId) });
  if (!row) throw new Error("no notification row");
  return row;
}

/** Pretend the queued row has been waiting `minutes` already, so backoff windows elapse. */
async function ageQueue(id: string, minutes: number) {
  await db
    .update(notifications)
    .set({ emailQueuedAt: new Date(Date.now() - minutes * MINUTE) })
    .where(eq(notifications.id, id));
}

beforeEach(async () => {
  await truncateAll();
  mockSend.mockReset();
  mockSend.mockResolvedValue({ delivered: true });
  mockConfigured.mockReset();
  mockConfigured.mockReturnValue(true);
});

describe("notify(): queue decision", () => {
  it("queues an email for a categorised event", async () => {
    const u = await student();
    await notify({ userId: u.id, type: "booking.confirmed", title: "Session confirmed", body: "Your payment was verified.", href: `/dashboard/bookings/x` });
    const row = await rowFor(u.id);
    expect(row.emailStatus).toBe("queued");
    expect(row.emailQueuedAt).toBeInstanceOf(Date);
    expect(row.emailAttempts).toBe(0);
    expect(row.emailSentAt).toBeNull();
    expect(mockSend).not.toHaveBeenCalled(); // never sent inline, inside the caller's transaction
  });

  it("skips an uncategorised type instead of emailing it", async () => {
    const u = await student();
    await notify({ userId: u.id, type: "something.invented", title: "Hello", body: "New event nobody categorised." });
    const row = await rowFor(u.id);
    expect(row.emailStatus).toBe("skipped");
    expect(row.emailError).toMatch(/in-app only/i);
    expect(row.emailQueuedAt).toBeNull();
  });

  it("skips a category the user turned off", async () => {
    const u = await student({ bookings: false });
    await notify({ userId: u.id, type: "booking.confirmed", title: "Session confirmed", body: "Body." });
    const row = await rowFor(u.id);
    expect(row.emailStatus).toBe("skipped");
    expect(row.emailError).toMatch(/turned this category off/i);
  });

  it("still queues other categories when one is off", async () => {
    const u = await student({ bookings: false });
    await notify({ userId: u.id, type: "payout.approved", title: "Payout approved", body: "Body." });
    expect((await rowFor(u.id)).emailStatus).toBe("queued");
    expect(emailEnabledFor({ emailPrefs: { bookings: false } }, "payout.approved")).toBe(true);
  });

  it("skips an unverified address", async () => {
    const u = await student();
    await db.update(users).set({ emailVerifiedAt: null }).where(eq(users.id, u.id));
    await notify({ userId: u.id, type: "booking.confirmed", title: "Session confirmed", body: "Body." });
    expect((await rowFor(u.id)).emailError).toMatch(/not verified/i);
  });

  it("de-duplicates on dedupeKey", async () => {
    const u = await student();
    const n = { userId: u.id, type: "booking.confirmed", title: "Session confirmed", body: "Body.", dedupeKey: `notify:bk:abc:student_confirmed` };
    await notify(n);
    await notify(n);
    const rows = await db.select().from(notifications).where(eq(notifications.userId, u.id));
    expect(rows).toHaveLength(1);
  });
});

describe("flushEmailQueue()", () => {
  it("sends queued rows and marks them sent", async () => {
    const u = await student();
    await notify({ userId: u.id, type: "verification.identity", title: "Identity verification approved", body: "Your document was verified.", href: "/tutor/profile" });
    const result = await flushEmailQueue({ limit: 10 });
    expect(result).toMatchObject({ claimed: 1, sent: 1, failed: 0, skipped: 0, providerConfigured: true });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0].to).toBe(u.email);
    expect(mockSend.mock.calls[0][0].subject).toBe("Identity verification approved");
    const row = await rowFor(u.id);
    expect(row.emailStatus).toBe("sent");
    expect(row.emailSentAt).toBeInstanceOf(Date);
    expect(row.emailAttempts).toBe(1);
    expect(row.emailError).toBeNull();
  });

  it("never sends the same row twice when two workers flush at once", async () => {
    const u = await student();
    for (const i of [1, 2, 3]) {
      await notify({ userId: u.id, type: "booking.confirmed", title: `Session ${i} confirmed`, body: "Body.", dedupeKey: `concurrent:${i}` });
    }
    const [a, b] = await Promise.all([flushEmailQueue({ limit: 10 }), flushEmailQueue({ limit: 10 })]);
    expect(mockSend).toHaveBeenCalledTimes(3);
    expect(a.sent + b.sent).toBe(3);
    expect(a.claimed + b.claimed).toBe(3);
    const rows = await db.select().from(notifications).where(eq(notifications.userId, u.id));
    expect(rows.every((r) => r.emailStatus === "sent")).toBe(true);
    expect(rows.every((r) => r.emailAttempts === 1)).toBe(true);
  });

  it("respects a preference turned off after the row was queued", async () => {
    const u = await student();
    await notify({ userId: u.id, type: "booking.confirmed", title: "Session confirmed", body: "Body." });
    await db.update(users).set({ emailPrefs: { bookings: false } }).where(eq(users.id, u.id));
    const result = await flushEmailQueue({ limit: 10 });
    expect(result).toMatchObject({ sent: 0, skipped: 1 });
    expect(mockSend).not.toHaveBeenCalled();
    expect((await rowFor(u.id)).emailStatus).toBe("skipped");
  });

  it("marks a provider failure failed, counts the attempt and retries on the next flush", async () => {
    const u = await student();
    mockSend.mockResolvedValue({ delivered: false, error: "550 mailbox unavailable" });
    await notify({ userId: u.id, type: "payout.completed", title: "Payout sent", body: "Body." });
    const first = await flushEmailQueue({ limit: 10 });
    expect(first).toMatchObject({ claimed: 1, sent: 0, failed: 1 });
    let row = await rowFor(u.id);
    expect(row.emailStatus).toBe("failed");
    expect(row.emailAttempts).toBe(1);
    expect(row.emailError).toContain("550 mailbox unavailable");
    expect(row.emailSentAt).toBeNull();

    // Backoff: not due again immediately, due after the first window.
    expect((await flushEmailQueue({ limit: 10 })).claimed).toBe(0);
    mockSend.mockResolvedValue({ delivered: true });
    const retry = await flushEmailQueue({ limit: 10, now: new Date(Date.now() + 10 * MINUTE) });
    expect(retry).toMatchObject({ claimed: 1, sent: 1 });
    row = await rowFor(u.id);
    expect(row.emailStatus).toBe("sent");
    expect(row.emailAttempts).toBe(2);
  });

  it("stops retrying after the last attempt", async () => {
    const u = await student();
    mockSend.mockResolvedValue({ delivered: false, error: "connection refused" });
    await notify({ userId: u.id, type: "reward.paid", title: "Reward paid", body: "Body." });
    const row = await rowFor(u.id);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      await ageQueue(row.id, 24 * 60); // every backoff window has elapsed
      const r = await flushEmailQueue({ limit: 10 });
      expect(r.claimed).toBe(1);
      expect(r.failed).toBe(1);
    }
    const exhausted = await rowFor(u.id);
    expect(exhausted.emailAttempts).toBe(MAX_ATTEMPTS);
    expect(exhausted.emailStatus).toBe("failed");
    expect(exhausted.emailError).toMatch(/gave up after 4 attempts/);

    await ageQueue(row.id, 7 * 24 * 60);
    expect(mockSend).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect((await flushEmailQueue({ limit: 10 })).claimed).toBe(0);
    expect(mockSend).toHaveBeenCalledTimes(MAX_ATTEMPTS); // no fifth attempt
    expect((await rowFor(u.id)).emailAttempts).toBe(MAX_ATTEMPTS);
  });

  it("marks rows skipped, not failed, when no provider is configured", async () => {
    mockConfigured.mockReturnValue(false);
    const u = await student();
    await notify({ userId: u.id, type: "booking.confirmed", title: "Session confirmed", body: "Body." });
    const result = await flushEmailQueue({ limit: 10 });
    expect(result).toMatchObject({ claimed: 1, sent: 0, failed: 0, skipped: 1, providerConfigured: false });
    expect(result.note).toMatch(/not configured/i);
    expect(mockSend).not.toHaveBeenCalled();
    const row = await rowFor(u.id);
    expect(row.emailStatus).toBe("skipped");
    expect(row.emailAttempts).toBe(0); // an attempt that never happened is not counted
    expect(row.emailError).toMatch(/not configured/i);
  });

  it("reports nothing to do on an empty queue", async () => {
    expect(await flushEmailQueue({ limit: 10 })).toMatchObject({ claimed: 0, sent: 0, failed: 0, skipped: 0 });
  });
});

describe("renderNotificationEmail()", () => {
  const rendered = () =>
    renderNotificationEmail({
      user: { fullName: "Ada Obi", displayName: "Ada" },
      title: "Session confirmed",
      body: "Your payment was verified and the session is booked.",
      href: "/dashboard/bookings/7f0c",
      category: "bookings",
    });

  it("includes the CTA link, the preferences link and the organisation name", () => {
    const { subject, html, text } = rendered();
    expect(subject).toBe("Session confirmed");
    expect(html).toContain("https://tutorlink.test/dashboard/bookings/7f0c");
    expect(html).toContain("https://tutorlink.test/settings/notifications");
    expect(html).toContain("TutorLink");
    expect(html).toContain("Hi Ada,");
    expect(text).toContain("https://tutorlink.test/dashboard/bookings/7f0c");
    expect(text).toContain("https://tutorlink.test/settings/notifications");
  });

  it("renders no raw undefined, no remote image and no tracking pixel", () => {
    for (const c of CATEGORIES) {
      const { html, text } = renderNotificationEmail({ user: { fullName: null, displayName: null }, title: "Update", body: "Body.", category: c.key });
      expect(html).not.toMatch(/undefined|null|\[object/);
      expect(text).not.toMatch(/undefined|null|\[object/);
      expect(html).not.toMatch(/<img/i);
      expect(html).toContain("Hi there,"); // neutral greeting rather than a blank
      expect(html).toContain(c.label);
    }
  });

  it("escapes user-supplied content", () => {
    const { html } = renderNotificationEmail({ user: { fullName: "A <b>", displayName: null }, title: 'Quote " and <script>', body: "<script>alert(1)</script>", category: "account" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("omits the button when there is no link", () => {
    const { html, text } = renderNotificationEmail({ user: { fullName: "Ada Obi" }, title: "Update", body: "Body.", href: null, category: "account" });
    expect(html).not.toContain("Open TutorLink");
    expect(text).not.toMatch(/Open TutorLink/);
    expect(html).toContain("https://tutorlink.test/settings/notifications");
  });
});
