import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { auditLogs, emailSuppressions, newsletterAutomations, newsletterCampaigns, newsletterLinks, newsletterRecipients, newsletterSubscriptions, notifications, themeEvents, users } from "@/db/schema";
import type { OutgoingEmail, SentEmail } from "@/lib/email";
import { contrast, easterSunday, eventDays, eventWindow, inkOn, isDay, pickMoments } from "@/lib/moments";
import { okUrl, renderNewsletter, SAMPLE, validateBlocks, type Block } from "@/lib/newsletter-blocks";
import { verifySvix } from "@/lib/svix";
import { platformDay } from "@/lib/time";
import { activateEvent, deleteEvent, getEvent, listEvents, saveEvent, setEventEnabled, type EventInput } from "@/server/moments";
import { MOMENTS } from "@/data/moments";
import { seedMoments } from "@/server/moments-seed";
import { cancelCampaign, copyCampaign, estimateAudience, flushNewsletters, getCampaign, newsToken, pauseCampaign, readToken, recordClick, recordOpen, recordProviderEvent, reviewCampaign, saveCampaign, scheduleCampaign, sendTest, setNewsletterConsent, startDueCampaigns, submitCampaign, unsubscribe, type CampaignInput } from "@/server/newsletter";
import { runAutomations, setAutomationStatus } from "@/server/newsletter-automations";
import { createUser, truncateAll } from "./setup";

const boss = (id: string) => ({ id, adminRole: "super" as const, stepUpAt: new Date() });
const writer = (id: string, ...perms: string[]) => ({ id, adminRole: "content" as const, stepUpAt: new Date(), permissions: new Set(perms) as never });
const letter = (over: Partial<CampaignInput> = {}): CampaignInput => ({ name: "", subject: "Hello {{first_name}}", preheader: "News", blocks: [{ type: "text", text: "Read **this** and [the page](/challenges)." }, { type: "button", label: "Go", url: "https://example.org/a?b=1&c=2" }], audience: ["all"], alsoNotify: false, ...over });

/** A stand-in for the mail service that only remembers what it was given. */
function mailbox(answer: (m: OutgoingEmail) => SentEmail = () => ({ delivered: true, id: crypto.randomUUID() })) {
  const got: OutgoingEmail[] = [];
  return { got, send: async (m: OutgoingEmail) => (got.push(m), answer(m)) };
}
const reader = async (over: Parameters<typeof createUser>[0] = {}, yes = true) => {
  const u = await createUser({ roles: ["student"], ...over });
  if (yes) await setNewsletterConsent(u.id, true, "test");
  return u;
};
async function sendAll(actorId: string, d = letter(), box = mailbox()) {
  const c = await saveCampaign(boss(actorId), null, d);
  await scheduleCampaign(boss(actorId), c.id, null);
  await startDueCampaigns(new Date(Date.now() + 1000));
  const r = await flushNewsletters({ send: box.send, configured: true, now: new Date(Date.now() + 2000) });
  return { c, r, ...box };
}

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`delete from platform_settings where key like 'newsletter.%'`);
  await db.update(newsletterAutomations).set({ status: "off", lastRunAt: null, activatedAt: null });
});

describe("moments: dates", () => {
  it("knows Easter and the weekday rules", () => {
    expect([2024, 2025, 2026, 2027, 2038].map(easterSunday)).toEqual(["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2038-04-25"]);
    expect(eventDays({ type: "nth", month: 11, weekday: 4, n: 3 }, 2026)?.from).toBe("2026-11-19");
    expect(eventDays({ type: "nth", month: 5, weekday: 1, n: -1 }, 2027)?.from).toBe("2027-05-31");
    expect(isDay("2027-02-29")).toBe(false);
  });

  it("runs across the end of the year and then points at the next one", () => {
    const ny = { rule: { type: "fixed", month: 1, day: 1 } as const, leadDays: 2, tailDays: 3 };
    expect(eventWindow(ny, "2026-12-31")).toEqual({ from: "2026-12-30", to: "2027-01-04", running: true });
    expect(eventWindow(ny, "2027-01-04")?.running).toBe(true);
    expect(eventWindow(ny, "2027-01-05")).toMatchObject({ from: "2027-12-30", running: false });
    expect(eventWindow({ rule: { type: "dates", from: "2026-01-01", to: "2026-01-02" }, leadDays: 0, tailDays: 0 }, "2026-02-01")).toBeNull();
  });

  it("shows one theme by priority, the rest as messages, and lets staff force one", () => {
    const now = new Date("2026-12-23T11:00:00Z");
    const base = { leadDays: 0, tailDays: 0, kind: "theme" as const, enabled: true, forcedUntil: null, rule: { type: "dates", from: "2026-12-20", to: "2026-12-26" } as const };
    const low = { ...base, name: "low", priority: 10 }, high = { ...base, name: "high", priority: 90 }, note = { ...base, name: "note", kind: "announcement" as const, priority: 99 };
    const off = { ...base, name: "off", priority: 100, enabled: false }, forced = { ...base, name: "forced", priority: 1, rule: { type: "fixed", month: 6, day: 1 } as const, forcedUntil: new Date("2026-12-24T00:00:00Z") };
    const a = pickMoments([low, high, note, off], now);
    expect(a.primary?.name).toBe("high");
    expect(a.others.map((x) => x.name).sort()).toEqual(["low", "note"]);
    expect(pickMoments([low, high, forced], now).primary?.name).toBe("forced");
    expect(pickMoments([low, high, forced], new Date("2026-12-25T00:00:00Z")).primary?.name).toBe("high");
  });

  it("ships readable colours for all 18 occasions", () => {
    expect(MOMENTS).toHaveLength(18);
    for (const m of MOMENTS) for (const s of [m.palette.light, m.palette.dark]) expect(contrast(s.a, inkOn(s.a)), m.name).toBeGreaterThanOrEqual(4.5);
  });
});

describe("moments: manager", () => {
  const event: EventInput = { name: "Test week", kind: "theme", rule: { type: "dates", from: platformDay(), to: platformDay() }, leadDays: 0, tailDays: 0, message: "Hello", linkLabel: null, linkHref: null, palette: { light: { a: "#024ea2", b: "#01a09c", wash: "#ffffff" }, dark: { a: "#6aa0e3", b: "#2cc2bd", wash: "#0f2547" } }, motif: "star", animation: "none", interaction: { type: "none" }, priority: 100, enabled: true };

  it("creates, edits, forces, switches off and deletes, with a record of each", async () => {
    const a = await createUser({ adminRole: "super" });
    const id = await saveEvent(boss(a.id), null, event);
    expect((await listEvents()).find((r) => r.e.id === id)?.state).toBe("primary");
    await saveEvent(boss(a.id), id, { ...event, message: "Changed" });
    await setEventEnabled(boss(a.id), id, false);
    expect((await listEvents()).find((r) => r.e.id === id)?.state).toBe("off");
    await activateEvent(boss(a.id), id, platformDay());
    expect((await listEvents()).find((r) => r.e.id === id)?.state).toBe("primary");
    await deleteEvent(boss(a.id), id);
    expect(await getEvent(id)).toBeUndefined();
    expect(await db.$count(auditLogs, eq(auditLogs.actorId, a.id))).toBeGreaterThanOrEqual(5);
  });

  it("refuses bad input and staff without the permission", async () => {
    const a = await createUser({ adminRole: "super" });
    for (const bad of [{ rule: { type: "fixed", month: 2, day: 30 } }, { palette: { ...event.palette, light: { a: "red;}", b: "#000000", wash: "#000000" } } }, { linkHref: "javascript:alert(1)", linkLabel: "x" }, { motif: "nope" }] as Partial<EventInput>[]) await expect(saveEvent(boss(a.id), null, { ...event, ...bad })).rejects.toThrow();
    await expect(saveEvent(writer(a.id, "newsletter.view"), null, event)).rejects.toThrow();
  });

  it("does not bring back or overwrite an occasion the staff changed", async () => {
    const [x] = await db.select().from(themeEvents).where(eq(themeEvents.key, "christmas"));
    await db.update(themeEvents).set({ message: "Ours" }).where(eq(themeEvents.id, x.id));
    await seedMoments();
    expect((await getEvent(x.id))?.message).toBe("Ours");
    await db.update(themeEvents).set({ message: x.message }).where(eq(themeEvents.id, x.id));
  });
});

describe("newsletter content", () => {
  it("escapes what a writer types and refuses unsafe links", () => {
    const blocks: Block[] = [{ type: "heading", text: "<img src=x onerror=alert(1)>" }, { type: "text", text: 'Hi <script>x</script> [a](javascript:alert(1)) [b](https://ok.example/"onclick=x)' }];
    const { html, text } = renderNewsletter({ subject: "S <b>", preheader: "", blocks, values: SAMPLE, dynamic: {}, baseUrl: "https://t.example" });
    expect(html).not.toMatch(/<script|<img src=x|href="javascript/i);
    expect(html).toContain("&lt;script&gt;");
    expect(text).toContain("<script>");
    expect(["https://a.example", "/x", "mailto:a@b.c"].every(okUrl)).toBe(true);
    expect(["//evil.example", "http://a.example", "javascript:1", 'https://a" b'].some(okUrl)).toBe(false);
    expect(validateBlocks([{ type: "button", label: "Go", url: "//evil.example" }])).toBeTruthy();
    expect(validateBlocks([])).toBeTruthy();
  });

  it("makes a list out of dashes that follow a line of words", () => {
    const { html } = renderNewsletter({ subject: "x", preheader: "", blocks: [{ type: "text", text: "Three:\n- **One**\n- Two\nEnd" }], values: SAMPLE, dynamic: {}, baseUrl: "" });
    expect(html).toMatch(/Three:<\/p><ul[^>]*><li[^>]*><strong>One<\/strong><\/li><li[^>]*>Two<\/li><\/ul><p[^>]*>End/);
  });

  it("puts a hostile name into the letter as plain words", () => {
    const { html } = renderNewsletter({ subject: "x", preheader: "", blocks: [{ type: "text", text: "Hi {{first_name}}" }], values: { ...SAMPLE, first_name: "<a href=//evil>**Ada**" }, dynamic: {}, baseUrl: "https://t.example" });
    expect(html).not.toContain("<a href=//evil");
  });
});

describe("newsletter audience and consent", () => {
  it("counts each person once across groups, and only those who said yes", async () => {
    const a = await reader({ roles: ["student", "tutor"] });
    await reader();
    await reader({}, false);
    const blocked = await reader();
    await db.insert(emailSuppressions).values({ email: blocked.email, reason: "bounce", detail: "" });
    expect(await estimateAudience(["students", "tutors", "all"])).toMatchObject({ willReceive: 2 });
    const r = await sendAll(a.id, letter({ audience: ["students", "tutors", "verified_tutors", "all"] }));
    expect(r.got.map((m) => m.to).filter((t) => t === a.email)).toHaveLength(1);
    expect(r.got).toHaveLength(2);
    // The groups themselves are the only ones that may be named.
    await expect(saveCampaign(boss(a.id), null, letter({ audience: ["1=1) or (true"] }))).rejects.toThrow();
  });

  it("unsubscribes by link, stops queued letters, and leaves account messages alone", async () => {
    const a = await createUser({ adminRole: "super" });
    const u = await reader();
    const r = await sendAll(a.id);
    const [row] = await db.select().from(newsletterRecipients).where(eq(newsletterRecipients.userId, u.id));
    expect(r.got[0].headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(r.got[0].html).toContain(`/unsubscribe/${newsToken(row.id)}`);
    expect(await unsubscribe(`${row.id}.wrong`, "email_link")).toBe(false);
    expect(await unsubscribe(newsToken(row.id), "one_click")).toBe(true);
    expect(await db.query.newsletterSubscriptions.findFirst({ where: eq(newsletterSubscriptions.userId, u.id) })).toMatchObject({ subscribed: false });
    const second = await sendAll(a.id);
    expect(second.got).toHaveLength(0);
    // Transactional mail does not look at newsletter consent.
    const { notify } = await import("@/lib/notify");
    await notify({ userId: u.id, type: "refund.completed", title: "Paid", body: "Paid", href: "/" } as never);
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, u.id));
    expect(n.emailStatus).toBe("queued");
  });

  it("skips someone who leaves between queueing and sending", async () => {
    const a = await createUser({ adminRole: "super" });
    const u = await reader();
    const c = await saveCampaign(boss(a.id), null, letter());
    await scheduleCampaign(boss(a.id), c.id, null);
    await startDueCampaigns(new Date(Date.now() + 1000));
    await setNewsletterConsent(u.id, false, "account");
    const box = mailbox();
    expect(await flushNewsletters({ send: box.send, configured: true, now: new Date(Date.now() + 2000) })).toMatchObject({ sent: 0, skipped: 1 });
    expect((await getCampaign(c.id))?.status).toBe("sent");
  });
});

describe("newsletter permissions and approval", () => {
  it("needs approval by someone else, and again after an edit", async () => {
    const w = await createUser({ adminRole: "content" }), ap = await createUser({ adminRole: "content" });
    const W = writer(w.id, "newsletter.create", "newsletter.edit", "newsletter.audience", "newsletter.schedule", "newsletter.send", "newsletter.approve"), A = writer(ap.id, "newsletter.approve");
    const c = await saveCampaign(W, null, letter());
    await expect(scheduleCampaign(W, c.id, null)).rejects.toThrow(/approval/);
    await submitCampaign(W, c.id);
    await expect(reviewCampaign(W, c.id, true, "")).rejects.toThrow(/Someone else/);
    await expect(reviewCampaign(A, c.id, false, "")).rejects.toThrow();
    await reviewCampaign(A, c.id, true, "");
    await saveCampaign(W, c.id, letter({ subject: "Changed" }));
    await expect(scheduleCampaign(W, c.id, null)).rejects.toThrow(/approval/);
    await reviewCampaign(A, c.id, true, "");
    expect((await scheduleCampaign(W, c.id, new Date(Date.now() + 3_600_000))).status).toBe("scheduled");
    await expect(saveCampaign(W, c.id, letter())).rejects.toThrow(/no longer/);
  });

  it("checks every step on the server", async () => {
    const a = await createUser({ adminRole: "super" });
    const c = await saveCampaign(boss(a.id), null, letter());
    const V = writer(a.id, "newsletter.view", "newsletter.edit");
    await expect(saveCampaign(V, null, letter())).rejects.toThrow();
    await expect(saveCampaign(V, c.id, letter({ audience: ["students"] }))).rejects.toThrow(/audience/);
    await expect(saveCampaign(V, c.id, letter())).resolves.toBeTruthy();
    for (const f of [() => scheduleCampaign(V, c.id, null), () => reviewCampaign(V, c.id, true, ""), () => pauseCampaign(V, c.id), () => cancelCampaign(V, c.id), () => copyCampaign(V, c.id), () => sendTest(V, c.id), () => setAutomationStatus(V, "weekly", "active")]) await expect(f()).rejects.toThrow();
    const stranger = { id: a.id, adminRole: null };
    await expect(saveCampaign(stranger, null, letter())).rejects.toThrow();
  });
});

describe("newsletter sending", () => {
  it("keeps to the daily limit, and pausing or cancelling stops it", async () => {
    const a = await createUser({ adminRole: "super" });
    for (let i = 0; i < 5; i++) await reader();
    const { setSetting } = await import("@/lib/settings");
    await setSetting("newsletter.daily_cap", 3, null);
    const { c, got, send } = await sendAll(a.id);
    expect(got).toHaveLength(3);
    expect(await flushNewsletters({ send, configured: true })).toMatchObject({ sent: 0, note: expect.stringContaining("limit") });
    await pauseCampaign(boss(a.id), c.id);
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    expect((await flushNewsletters({ send, configured: true, now: tomorrow })).sent).toBe(0);
    await cancelCampaign(boss(a.id), c.id);
    expect(await db.$count(newsletterRecipients, eq(newsletterRecipients.status, "skipped"))).toBe(2);
  });

  it("retries a passing fault three times, and blocks an address that bounces", async () => {
    const a = await createUser({ adminRole: "super" });
    const flaky = await reader(), gone = await reader();
    const box = mailbox((m) => ({ delivered: false, error: m.to === gone.email ? "550 5.1.1 user unknown" : "421 try later" }));
    const { r, c } = await sendAll(a.id, letter(), box);
    expect(r).toMatchObject({ failed: 1, retry: 1 });
    expect(await db.query.emailSuppressions.findFirst()).toMatchObject({ email: gone.email, reason: "bounce" });
    for (const h of [1, 3, 6]) await flushNewsletters({ send: box.send, configured: true, now: new Date(Date.now() + h * 3_600_000) });
    expect(box.got.filter((m) => m.to === flaky.email)).toHaveLength(3);
    expect((await getCampaign(c.id))?.status).toBe("sent");
  });

  it("never repeats a letter whose run died part-way, and starting twice adds nobody twice", async () => {
    const a = await createUser({ adminRole: "super" });
    await reader();
    const c = await saveCampaign(boss(a.id), null, letter());
    await scheduleCampaign(boss(a.id), c.id, null);
    const soon = new Date(Date.now() + 1000);
    await Promise.all([startDueCampaigns(soon), startDueCampaigns(soon)]);
    expect(await db.$count(newsletterRecipients)).toBe(1);
    await db.update(newsletterRecipients).set({ status: "sending", nextAttemptAt: new Date(Date.now() - 2 * 3_600_000) });
    const box = mailbox();
    await flushNewsletters({ send: box.send, configured: true });
    expect(box.got).toHaveLength(0);
    expect((await db.query.newsletterRecipients.findFirst())?.status).toBe("failed");
  });

  it("sends each letter once when two runs overlap", async () => {
    const a = await createUser({ adminRole: "super" });
    for (let i = 0; i < 6; i++) await reader();
    const c = await saveCampaign(boss(a.id), null, letter());
    await scheduleCampaign(boss(a.id), c.id, null);
    await startDueCampaigns(new Date(Date.now() + 1000));
    const box = mailbox(), now = new Date(Date.now() + 2000);
    await Promise.all([1, 2, 3].map(() => flushNewsletters({ send: box.send, configured: true, now })));
    expect(new Set(box.got.map((m) => m.to)).size).toBe(6);
    expect(box.got).toHaveLength(6);
  });

  it("sends nothing when email is not set up, and a test only to the person asking", async () => {
    const a = await createUser({ adminRole: "super" });
    await reader();
    const c = await saveCampaign(boss(a.id), null, letter());
    const box = mailbox();
    await sendTest(boss(a.id), c.id, box.send);
    expect(box.got.map((m) => m.to)).toEqual([a.email]);
    await scheduleCampaign(boss(a.id), c.id, null);
    await startDueCampaigns(new Date(Date.now() + 1000));
    expect((await flushNewsletters({ send: box.send, configured: false })).note).toBeTruthy();
    expect(box.got).toHaveLength(1);
  });
});

describe("newsletter tracking", () => {
  it("counts opens and clicks, and only leads to addresses in that letter", async () => {
    const a = await createUser({ adminRole: "super" });
    await reader();
    const { c } = await sendAll(a.id);
    const [row] = await db.select().from(newsletterRecipients);
    const token = newsToken(row.id);
    const links = await db.select().from(newsletterLinks).where(eq(newsletterLinks.campaignId, c.id));
    await recordOpen(token);
    expect(await recordClick(token, links.find((l) => l.url.startsWith("https"))!.id)).toBe("https://example.org/a?b=1&c=2");
    const other = await saveCampaign(boss(a.id), null, letter());
    const [foreign] = await db.insert(newsletterLinks).values({ campaignId: other.id, url: "https://evil.example" }).returning();
    expect(await recordClick(token, foreign.id)).toBeNull();
    expect(await recordClick(token, 99999)).toBeNull();
    expect(readToken(`${row.id}.x`)).toBeNull();
    expect((await db.query.newsletterRecipients.findFirst())?.clickedAt).toBeTruthy();
  });

  it("checks the mail service's signature, and acts on bounces and spam reports", async () => {
    const secret = `whsec_${Buffer.from("test-secret").toString("base64")}`, ts = Math.floor(Date.now() / 1000), body = '{"a":1}';
    const sig = createHmac("sha256", "test-secret").update(`m1.${ts}.${body}`).digest("base64");
    const h = (s: string, t = ts) => new Headers({ "svix-id": "m1", "svix-timestamp": String(t), "svix-signature": `v1,${s}` });
    expect(verifySvix(body, h(sig), secret)).toBe(true);
    expect(verifySvix(`${body} `, h(sig), secret)).toBe(false);
    expect(verifySvix(body, h(sig, ts - 900), secret)).toBe(false);
    const a = await createUser({ adminRole: "super" });
    const u = await reader();
    await sendAll(a.id);
    const [row] = await db.select().from(newsletterRecipients);
    await recordProviderEvent({ type: "complained", providerId: row.providerId, email: null, detail: "spam" });
    expect(await db.query.newsletterSubscriptions.findFirst({ where: eq(newsletterSubscriptions.userId, u.id) })).toMatchObject({ subscribed: false });
    expect(await db.query.emailSuppressions.findFirst()).toMatchObject({ reason: "complaint" });
  });
});

describe("automatic newsletters", () => {
  const at = (iso: string) => new Date(`${iso}+01:00`);
  it("are off until switched on, then go out once per period in Lagos time", async () => {
    const a = await createUser({ adminRole: "super" });
    await reader();
    const monday = at("2026-12-28T09:30:00");
    expect(await runAutomations(monday)).toEqual({});
    await setAutomationStatus(boss(a.id), "weekly", "active");
    expect(await runAutomations(at("2026-12-28T08:30:00"))).toEqual({});
    expect(Object.keys(await runAutomations(monday))).toEqual(["weekly"]);
    expect(await runAutomations(at("2026-12-28T12:00:00"))).toEqual({});
    expect(await runAutomations(at("2026-12-29T09:30:00"))).toEqual({});
    expect(await db.$count(newsletterCampaigns)).toBe(1);
    await setAutomationStatus(boss(a.id), "weekly", "paused");
    expect(await runAutomations(at("2027-01-04T09:30:00"))).toEqual({});
  });

  it("sends Christmas on the day only", async () => {
    const a = await createUser({ adminRole: "super" });
    await setAutomationStatus(boss(a.id), "christmas", "active");
    expect(await runAutomations(at("2026-12-24T10:00:00"))).toEqual({});
    expect(Object.keys(await runAutomations(at("2026-12-25T08:15:00")))).toEqual(["christmas"]);
    expect(await runAutomations(at("2026-12-25T18:15:00"))).toEqual({});
  });

  it("welcomes each new person once, and nobody from before it was on", async () => {
    const a = await createUser({ adminRole: "super" });
    const old = await reader();
    await db.update(users).set({ createdAt: new Date(Date.now() - 86_400_000) }).where(eq(users.id, old.id));
    await setAutomationStatus(boss(a.id), "welcome", "active");
    await db.update(newsletterAutomations).set({ activatedAt: new Date(Date.now() - 3_600_000) }).where(eq(newsletterAutomations.key, "welcome"));
    const one = await reader();
    const box = mailbox();
    const go = async (h: number) => (await runAutomations(new Date(Date.now() + h * 1000)), await flushNewsletters({ send: box.send, configured: true, now: new Date(Date.now() + h * 1000 + 500) }));
    await go(1);
    await go(2);
    const two = await reader();
    await go(3);
    expect(box.got.map((m) => m.to)).toEqual([one.email, two.email]);
  });

  it("announces a feature again only when its words change", async () => {
    const a = await createUser({ adminRole: "super" });
    await reader();
    await setAutomationStatus(boss(a.id), "features", "active");
    const d = (n: number) => new Date(Date.now() + n * 86_400_000);
    const noon = (n: number) => at(`${platformDay(d(n))}T12:00:00`);
    expect(Object.keys(await runAutomations(noon(1)))).toEqual(["features"]);
    await setAutomationStatus(boss(a.id), "features", "paused");
    await setAutomationStatus(boss(a.id), "features", "active");
    expect(await runAutomations(noon(2))).toEqual({});
  });
});
