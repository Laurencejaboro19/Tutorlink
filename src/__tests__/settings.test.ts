import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { accountRequests, bookings, learners, notifications, packages, sessions, tutorProfiles, users } from "@/db/schema";
import { hashPassword, type CurrentUser } from "@/lib/auth";
import { CATEGORIES, categoryEnabledFor, effectiveInAppPrefs, emailEnabledFor, inAppAlertFor, pushEnabledFor, TYPE_CATEGORIES } from "@/lib/notification-prefs";
import { notify } from "@/lib/notify";
import { privacyOf, publicAvatar } from "@/lib/privacy";
import { formatDate, formatDateTime, formatTime, isTimeZone, registerTimePrefs, type TimePrefs } from "@/lib/time";
import { can } from "@/server/access";
import { getBookingDetail } from "@/server/booking-queries";
import { askDeletion, copyOfMyData, deviceName, endDevice, endOtherDevices, finishDeletions, leavingCheck, listDevices, pauseAccount, welcomeBack } from "@/server/my-account";
import { sendSessionReminders } from "@/server/reminders";
import { createUser, truncateAll } from "./setup";

vi.mock("@/lib/email", async (orig) => ({ ...(await orig<typeof import("@/lib/email")>()), sendEmail: async () => ({ delivered: true }) }));

const PW = "Passw0rd123";
const reload = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id) })) as CurrentUser;
async function person(p: Parameters<typeof createUser>[0]) {
  const u = await createUser(p);
  await db.update(users).set({ passwordHash: await hashPassword(PW) }).where(eq(users.id, u.id));
  return reload(u.id);
}
const signIn = async (userId: string, n: number) => (await db.insert(sessions).values({ userId, tokenHash: `${userId}-${n}`, expiresAt: new Date(Date.now() + 1e8), userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile" }).returning())[0].id;
async function booking(studentId: string, tutorId: string, startsAt: Date, status: "confirmed" | "completed" = "confirmed") {
  await db.insert(tutorProfiles).values({ userId: tutorId }).onConflictDoNothing();
  const subject = await db.query.subjects.findFirst({ columns: { id: true } });
  const [pkg] = await db.insert(packages).values({ tutorId, title: "Maths help", description: "A clear description of the package.", subjectId: subject!.id, level: "senior_secondary", format: "online", durationMinutes: 60, priceNgn: "5000.00", status: "published" }).returning();
  const [b] = await db.insert(bookings).values({ studentId, tutorId, packageId: pkg.id, format: "online", startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), status, priceNgn: "5000.00", amountDueNgn: "5000.00", planCodeAtBooking: "free", commissionPct: "30.00", commissionNgn: "1500.00", tutorEarningNgn: "3500.00" }).returning();
  return b;
}

beforeEach(async () => {
  registerTimePrefs(() => null);
  await truncateAll();
});

describe("notification choices", () => {
  it("cannot switch off money and account safety", () => {
    const off = Object.fromEntries(CATEGORIES.map((c) => [c.key, false]));
    for (const [type, key] of Object.entries(TYPE_CATEGORIES)) {
      const locked = key === "payments" || key === "account";
      expect(emailEnabledFor({ emailPrefs: off }, type), type).toBe(locked);
      expect(inAppAlertFor({ inAppPrefs: off }, type), type).toBe(locked);
      expect(pushEnabledFor({ pushPrefs: off }, type), type).toBe(false);
    }
  });

  it("keeps a choice made before the categories were split", () => {
    for (const c of CATEGORIES.filter((c) => c.from)) {
      expect(categoryEnabledFor({ emailPrefs: { [c.from!]: false } }, c.key), c.key).toBe(false);
      expect(categoryEnabledFor({ emailPrefs: { [c.from!]: false, [c.key]: true } }, c.key), c.key).toBe(true);
    }
  });

  it("keeps a quiet notice in the app, already read", async () => {
    const u = await person({ isStudent: true });
    await db.update(users).set({ inAppPrefs: { ...effectiveInAppPrefs({}), rewards: false } }).where(eq(users.id, u.id));
    await notify({ userId: u.id, type: "achievement.badge", title: "Badge", body: "b" });
    await notify({ userId: u.id, type: "payout.completed", title: "Paid", body: "b" });
    const rows = await db.query.notifications.findMany({ where: eq(notifications.userId, u.id) });
    expect(Object.fromEntries(rows.map((r) => [r.title, r.readAt !== null]))).toEqual({ Badge: true, Paid: false });
  });
});

describe("dates and times", () => {
  const at = new Date("2026-12-24T17:30:00Z");
  const as = (p: TimePrefs) => registerTimePrefs(() => p);
  it("are Lagos time in the usual form when nobody chose otherwise", () => {
    expect([formatDateTime(at), formatDate(at), formatTime(at), formatDate("2026-12-24")]).toEqual(["24 Dec 2026, 18:30", "24 Dec 2026", "18:30", "24 Dec 2026"]);
  });
  it("follow the person's zone and name it, but a platform day never moves", () => {
    as({ tz: "America/New_York", date: "iso", hour12: true });
    expect(formatDateTime(at)).toMatch(/^2026-12-24, 12:30\spm (EST|GMT-5)$/);
    expect(formatDate(new Date("2026-12-25T02:00:00Z"))).toBe("2026-12-24");
    expect(formatDate("2026-12-25")).toBe("2026-12-25");
    as({ tz: "Africa/Lagos", date: "dmy", hour12: false });
    expect(formatDateTime(at)).toBe("24/12/2026, 18:30");
    as({ tz: "Africa/Lagos", date: "mdy", hour12: false });
    expect(formatDate(at)).toBe("12/24/2026");
  });
  it("accepts only real zones", () => {
    expect([isTimeZone("Europe/London"), isTimeZone("Mars/Base"), isTimeZone("'; drop table users")]).toEqual([true, false, false]);
  });
});

describe("privacy choices", () => {
  it("start as things were, and never share learning details unasked", () => {
    expect(privacyOf({ privacy: {} })).toEqual({ photo: "everyone", searchEngines: true, shareLearning: false });
    expect(publicAvatar({ avatarUrl: "/x", privacy: { photo: "contacts" } })).toBeNull();
  });
  it("show a tutor the learner's details only with the learner's word and a confirmed session", async () => {
    const [s, t] = [await person({ isStudent: true }), await person({ isTutor: true })];
    const b = await booking(s.id, t.id, new Date(Date.now() + 5 * 864e5));
    await db.insert(learners).values({ kind: "self", userId: s.id, createdBy: s.id, fullName: s.fullName, goals: "Pass JAMB" });
    const seen = async () => (await getBookingDetail(b.id, { id: t.id, side: "tutor" }))!.learning;
    expect(await seen()).toBeNull();
    await db.update(users).set({ privacy: { shareLearning: true } }).where(eq(users.id, s.id));
    expect(await seen()).toEqual([["Goals", "Pass JAMB"]]);
    await db.update(bookings).set({ status: "pending_payment" }).where(eq(bookings.id, b.id));
    expect(await seen()).toBeNull();
  });
});

describe("signed-in devices", () => {
  it("lists only my own and signs out one or all others", async () => {
    const [a, b] = [await person({ isStudent: true }), await person({ isStudent: true })];
    const [here, phone, tablet, theirs] = [await signIn(a.id, 1), await signIn(a.id, 2), await signIn(a.id, 3), await signIn(b.id, 1)];
    expect((await listDevices(a.id, here)).map((d) => [d.current, d.name])).toEqual([[true, "Chrome on Android"], [false, "Chrome on Android"], [false, "Chrome on Android"]]);
    await expect(endDevice(a.id, theirs, here)).rejects.toThrow("already signed out");
    await expect(endDevice(a.id, here, here)).rejects.toThrow("Use Sign out");
    await endDevice(a.id, phone, here);
    expect((await listDevices(a.id, here)).map((d) => d.id).sort()).toEqual([here, tablet].sort());
    expect(await endOtherDevices(a.id, here)).toBe(1);
    expect(await db.$count(sessions)).toBe(2);
  });
  it("names common browsers", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1")).toBe("Safari on iPhone");
    expect(deviceName("Mozilla/5.0 (Linux; Android 14; SM-A15) SamsungBrowser/25.0 Chrome/121 Mobile Safari/537")).toBe("Samsung Internet on Android");
    expect(deviceName(null)).toBe("Unknown device");
  });
});

describe("pausing and deleting", () => {
  it("needs the right password and nothing left open", async () => {
    const [s, t] = [await person({ isStudent: true }), await person({ isTutor: true })];
    await expect(pauseAccount(s, "wrong")).rejects.toThrow("not correct");
    const b = await booking(s.id, t.id, new Date(Date.now() + 864e5));
    for (const u of [s, t]) await expect(pauseAccount(u, PW)).rejects.toThrow("1 session still open");
    await expect(askDeletion(s, PW, "DELETE")).rejects.toThrow("1 session still open");
    await db.update(bookings).set({ status: "completed" }).where(eq(bookings.id, b.id));
    await expect(askDeletion(s, PW, "yes")).rejects.toThrow("Type DELETE");
    await pauseAccount(s, PW);
    expect((await reload(s.id)).deactivatedAt).not.toBeNull();
  });

  it("hides a paused tutor from new business and signs every device out", async () => {
    const [s, t] = [await person({ isStudent: true }), await person({ isTutor: true })];
    await signIn(t.id, 1);
    expect((await can(s.id, "booking.create", { counterpartyId: t.id })).ok).toBe(true);
    await pauseAccount(t, PW);
    expect(await can(s.id, "booking.create", { counterpartyId: t.id })).toMatchObject({ ok: false, who: "counterparty" });
    expect(await db.$count(sessions, eq(sessions.userId, t.id))).toBe(0);
    await welcomeBack(await reload(t.id));
    expect((await can(s.id, "booking.create", { counterpartyId: t.id })).ok).toBe(true);
  });

  it("erases only after the wait, keeps the records, and signing in calls it off", async () => {
    const [stays, goes, t] = [await person({ isStudent: true }), await person({ isStudent: true, name: "Gone Girl" }), await person({ isTutor: true })];
    const b = await booking(goes.id, t.id, new Date(Date.now() - 864e5), "completed");
    await db.insert(learners).values({ kind: "self", userId: goes.id, createdBy: goes.id, fullName: "Gone Girl", dateOfBirth: "2000-01-01", goals: "x" });
    for (const u of [stays, goes]) await askDeletion(u, PW, "delete");
    expect(await finishDeletions()).toBe(0);
    expect((await reload(goes.id)).email).toBe(goes.email);
    await welcomeBack(await reload(stays.id));
    expect(await finishDeletions(new Date(Date.now() + 15 * 864e5))).toBe(1);
    expect(await reload(stays.id)).toMatchObject({ email: stays.email, deactivatedAt: null, status: "active" });
    expect(await reload(goes.id)).toMatchObject({ status: "deleted", fullName: "Deleted user", phone: null });
    expect(await db.query.learners.findFirst({ where: eq(learners.userId, goes.id) })).toMatchObject({ fullName: "Deleted user", dateOfBirth: null, goals: null });
    expect((await db.query.bookings.findFirst({ where: eq(bookings.id, b.id) }))!.priceNgn).toBe("5000.00");
    expect((await db.select({ s: accountRequests.status }).from(accountRequests).where(eq(accountRequests.kind, "deletion"))).map((r) => r.s).sort()).toEqual(["cancelled", "done"]);
  });

  it("never lets the only Super Admin leave for good", async () => {
    const boss = await person({ adminRole: "super" });
    await expect(askDeletion(boss, PW, "DELETE")).rejects.toThrow("only Super Admin");
    const other = await person({ adminRole: "super" });
    await askDeletion(boss, PW, "DELETE");
    await expect(askDeletion(other, PW, "DELETE")).rejects.toThrow("only Super Admin");
  });

  it("explains what is lost", async () => {
    const s = await person({ isStudent: true });
    expect(await leavingCheck(s)).toEqual({ blockers: [], deletionBlockers: [], losses: [] });
  });
});

describe("a copy of my data", () => {
  it("has my records and none of the secrets", async () => {
    const [s, t] = [await person({ isStudent: true, name: "Ada Obi" }), await person({ isTutor: true, name: "Tunde Secretname" })];
    await booking(s.id, t.id, new Date(Date.now() - 864e5), "completed");
    await db.update(users).set({ mfaSecret: "SECRETSECRET", mfaRecoveryHashes: ["HASHHASH"] }).where(eq(users.id, s.id));
    await expect(copyOfMyData(s, "nope")).rejects.toThrow("not correct");
    const text = JSON.stringify(await copyOfMyData(await reload(s.id), PW));
    expect(text).toContain("Ada Obi");
    expect(JSON.parse(text).sessions).toHaveLength(1);
    for (const secret of [s.passwordHash, "SECRETSECRET", "HASHHASH", "Secretname", t.email, "tokenHash"]) expect(text, secret).not.toContain(secret);
    expect(await db.$count(accountRequests, and(eq(accountRequests.userId, s.id), eq(accountRequests.kind, "data_copy")))).toBe(1);
  });
});

describe("session reminders", () => {
  it("reach both sides once a day ahead and once in the last hour, in their own time", async () => {
    const [s, t] = [await person({ isStudent: true, name: "Ada Obi" }), await person({ isTutor: true, name: "Tunde Ojo" })];
    await db.update(users).set({ timezone: "Europe/London" }).where(eq(users.id, s.id));
    const now = new Date("2026-12-24T09:00:00Z");
    const b = await booking(s.id, t.id, new Date("2026-12-25T08:30:00Z"));
    await booking(s.id, t.id, new Date("2026-12-27T08:30:00Z"));
    await sendSessionReminders(now);
    await sendSessionReminders(new Date("2026-12-24T09:15:00Z"));
    const all = () => db.query.notifications.findMany({ where: sql`${notifications.type} = 'booking.reminder'`, orderBy: notifications.createdAt });
    const day = await all();
    expect(day).toHaveLength(2);
    expect(day.find((n) => n.userId === s.id)!.body).toContain("08:30 GMT");
    expect(day.find((n) => n.userId === t.id)).toMatchObject({ body: "Online with Ada, 25 Dec 2026, 09:30.", href: `/tutor/bookings/${b.id}` });
    await sendSessionReminders(new Date("2026-12-25T07:30:00Z"));
    await sendSessionReminders(new Date("2026-12-25T07:45:00Z"));
    expect(await all()).toHaveLength(4);
    await db.update(bookings).set({ status: "cancelled_by_student" }).where(eq(bookings.id, b.id));
    expect(await sendSessionReminders(new Date("2026-12-25T07:50:00Z"))).toBe(0);
  });
});
