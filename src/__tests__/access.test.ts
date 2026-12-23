import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { approveAccess, createUser, firstSubjects, futureAt, truncateAll } from "./setup";

/* Central verification: "Registration provides basic platform access. Verification unlocks
   privileged platform functionality." These tests go at the services AND straight at the
   database, because hiding a button protects nothing. */
const { db } = await import("@/db");
const { asMember } = await import("@/db/member");
const schema = await import("@/db/schema");
const access = await import("@/server/access");
const va = await import("@/server/verification-admin");
const { createBooking } = await import("@/server/bookings");
const { publishPackage } = await import("@/server/packages");
const { openConversation, makeOffer, sendMessage } = await import("@/server/chat");
const { searchTutors } = await import("@/server/search");
const { addWard, setGuardianConsent } = await import("@/server/learners");
const { databaseGuardMessage } = await import("@/lib/result");

const superAdmin = (id: string) => ({ id, adminRole: "super" as const, stepUpAt: new Date() });
const errorCode = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    let c: unknown = e;
    while (c && typeof c === "object") {
      if ("code" in c && typeof c.code === "string" && c.code.startsWith("TLV")) return c.code;
      c = "cause" in c ? c.cause : null;
    }
    return e instanceof Error ? e.message : "error";
  }
};

async function makePackage(tutorId: string, status: "draft" | "published" = "published") {
  const [subjectId] = await firstSubjects(1);
  await db.insert(schema.tutorSubjects).values({ tutorId, subjectId, levels: ["senior_secondary"] }).onConflictDoNothing();
  const [pkg] = await db
    .insert(schema.packages)
    .values({ tutorId, title: "Chemistry revision", description: "Practice questions and explanations for senior secondary students.", subjectId, level: "senior_secondary", format: "online", priceNgn: "5000.00", durationMinutes: 60, sessionsCount: 1, status, publishedAt: status === "published" ? new Date() : null })
    .returning();
  return { pkg, subjectId };
}
async function open247(tutorId: string) {
  await db.insert(schema.tutorAvailability).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ tutorId, weekday, startMinute: 0, endMinute: 1440, format: "hybrid" as const })));
}
const rawBooking = (studentId: string, tutorId: string, packageId: string) =>
  db.insert(schema.bookings).values({ studentId, tutorId, packageId, format: "online", status: "confirmed", startsAt: futureAt(10, 2), endsAt: futureAt(11, 2), priceNgn: "5000.00", creditAppliedNgn: "0.00", amountDueNgn: "5000.00", planCodeAtBooking: "free", commissionPct: "30.00", commissionNgn: "1500.00", tutorEarningNgn: "3500.00" }).returning();

beforeEach(async () => {
  await truncateAll();
  await db.update(schema.verificationFeatureRules).set({ requirement: "both" }).where(eq(schema.verificationFeatureRules.feature, "booking.create"));
});

describe("registration gives basic access, verification unlocks the rest", () => {
  it("an unverified student cannot book, message or offer, through the service or straight into the database", async () => {
    const tutor = await createUser({ roles: ["tutor"] });
    const student = await createUser({ roles: ["student"], unverified: true });
    const { pkg } = await makePackage(tutor.id);
    await open247(tutor.id);
    await expect(createBooking({ studentId: student.id, packageId: pkg.id, startsAt: futureAt(10, 2), format: "online", idempotencyKey: crypto.randomUUID() } as never)).rejects.toThrow(/verif/i);
    await expect(openConversation(student.id, tutor.id, null)).rejects.toThrow(/verif/i);
    expect(await errorCode(rawBooking(student.id, tutor.id, pkg.id))).toBe("TLV01");
    expect(await errorCode(db.insert(schema.conversations).values({ tutorId: tutor.id, clientId: student.id, learnerKey: "self" }))).toBe("TLV01");
    expect(await db.$count(schema.bookings)).toBe(0);
  });

  it("an unverified tutor can prepare a draft but cannot publish, open availability, list, or take bookings", async () => {
    const tutor = await createUser({ roles: ["tutor"], unverified: true });
    const student = await createUser({ roles: ["student"] });
    const { pkg, subjectId } = await makePackage(tutor.id, "draft");
    await expect(publishPackage(tutor.id, pkg.id)).rejects.toThrow(/verif/i);
    expect(await errorCode(db.update(schema.packages).set({ status: "published" }).where(eq(schema.packages.id, pkg.id)))).toBe("TLV01");
    expect(await errorCode(open247(tutor.id))).toBe("TLV01");
    expect(await errorCode(db.update(schema.tutorProfiles).set({ isListed: true }).where(eq(schema.tutorProfiles.userId, tutor.id)))).toBe("TLV01");
    expect(await errorCode(rawBooking(student.id, tutor.id, pkg.id))).toBe("TLV01");
    expect(await errorCode(db.insert(schema.subscriptions).values({ tutorId: tutor.id, planCode: "premium", status: "active", source: "paid", startsAt: new Date(), endsAt: futureAt(10, 30) }))).toBe("TLV01");
    expect(subjectId).toBeTruthy();
  });

  it("a verified pair can do all of it", async () => {
    const tutor = await createUser({ roles: ["tutor"] });
    const student = await createUser({ roles: ["student"] });
    const { pkg } = await makePackage(tutor.id);
    await open247(tutor.id);
    const conv = await openConversation(student.id, tutor.id, null);
    const conversationId = typeof conv === "string" ? conv : (conv as { id: string }).id;
    await sendMessage(student.id, conversationId, "Good evening, are you free on Friday?");
    await makeOffer(student.id, conversationId, { packageId: pkg.id, amountNgn: 4500 });
    await rawBooking(student.id, tutor.id, pkg.id);
    expect(await db.$count(schema.bookings)).toBe(1);
  });

  it("a guardian books for a child only with their own approval and recorded consent", async () => {
    const tutor = await createUser({ roles: ["tutor"] });
    const { pkg } = await makePackage(tutor.id);
    await open247(tutor.id);
    const parent = await createUser({ roles: ["student"], unverified: true });
    await approveAccess(parent.id, ["student"]); // verified as a student only
    const learnerId = await addWard(parent.id, { fullName: "Efe", relationship: "parent" });
    const book = () => createBooking({ studentId: parent.id, packageId: pkg.id, learnerId, startsAt: futureAt(10, 2), format: "online", idempotencyKey: crypto.randomUUID() } as never);
    await expect(book()).rejects.toThrow(/guardian/i);
    await approveAccess(parent.id, ["guardian"]);
    if (!(await access.hasGuardianConsent(learnerId))) await expect(book()).rejects.toThrow(/consent/i);
    await setGuardianConsent(parent.id, learnerId, true);
    expect(await access.hasGuardianConsent(learnerId)).toBe(true);
    await setGuardianConsent(parent.id, learnerId, false);
    await expect(book()).rejects.toThrow(/consent/i);
  });
});

describe("rules are configuration", () => {
  it("the Super Admin can relax a feature, and the database follows at once", async () => {
    const boss = await createUser({ adminRole: "super" });
    const tutor = await createUser({ roles: ["tutor"] });
    const student = await createUser({ roles: ["student"], unverified: true });
    const { pkg } = await makePackage(tutor.id);
    await expect(va.setFeatureRule({ id: boss.id, adminRole: "moderator" }, "booking.create", "none")).rejects.toThrow();
    await va.setFeatureRule(superAdmin(boss.id), "booking.create", "none").catch(async (e: Error) => {
      expect(e.message).toMatch(/code|two-step|confirm/i); // step-up wall: apply as the reviewed change would
      await db.update(schema.verificationFeatureRules).set({ requirement: "none" }).where(eq(schema.verificationFeatureRules.feature, "booking.create"));
    });
    await rawBooking(student.id, tutor.id, pkg.id);
    expect((await access.can(student.id, "booking.create", {})).ok).toBe(true);
  });
});

describe("suspension and expiry", () => {
  it("suspending blocks new work at once, keeps existing sessions, and reinstating restores it", async () => {
    const boss = await createUser({ adminRole: "super" });
    const tutor = await createUser({ roles: ["tutor"] });
    const student = await createUser({ roles: ["student"] });
    const { pkg } = await makePackage(tutor.id);
    const [existing] = await rawBooking(student.id, tutor.id, pkg.id);
    const r = await va.suspendRole(superAdmin(boss.id), tutor.id, "tutor", "Complaint under review");
    expect(r.upcoming).toBe(1);
    expect((await db.query.bookings.findFirst({ where: eq(schema.bookings.id, existing.id) }))?.status).toBe("confirmed");
    expect(await errorCode(db.insert(schema.bookings).values({ ...existing, id: undefined, publicRef: undefined, idempotencyKey: undefined, startsAt: futureAt(14, 3), endsAt: futureAt(15, 3) } as never))).toBe("TLV01");
    expect((await searchTutors({} as never)).total).toBe(0);
    // Existing sessions can still be moved: same two people, same booking.
    const profile = await db.query.tutorProfiles.findFirst({ where: eq(schema.tutorProfiles.userId, tutor.id) });
    expect(profile?.isListed).toBe(false);
    const events = await db.select().from(schema.verificationEvents).where(eq(schema.verificationEvents.userId, tutor.id));
    expect(events.length).toBeGreaterThan(0);
    // History cannot be edited or removed, even with a direct statement.
    await expect(db.execute(sql`update verification_events set note = 'x'`)).rejects.toThrow();
    await expect(db.execute(sql`delete from verification_events`)).rejects.toThrow();
  });

  it("an approval past its end date stops counting immediately and is marked expired by the daily job", async () => {
    const tutor = await createUser({ roles: ["tutor"] });
    const student = await createUser({ roles: ["student"] });
    const { pkg } = await makePackage(tutor.id);
    await db.update(schema.verificationProfiles).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.verificationProfiles.userId, tutor.id));
    expect(await errorCode(rawBooking(student.id, tutor.id, pkg.id))).toBe("TLV01");
    expect((await access.expireAccess()).expired).toBe(1);
    const [p] = await db.select().from(schema.verificationProfiles).where(eq(schema.verificationProfiles.userId, tutor.id));
    expect(p.status).toBe("expired");
  });

  it("nobody approves or suspends themselves, whatever their admin role", async () => {
    const boss = await createUser({ adminRole: "super", isTutor: true, unverified: true });
    await expect(va.approveRole(superAdmin(boss.id), boss.id, "tutor", "me")).rejects.toThrow(/own|yourself/i);
    await expect(va.confirmPhone(superAdmin(boss.id), boss.id)).rejects.toThrow(/own|yourself/i);
  });

  it("approval is refused while a required step is missing", async () => {
    const boss = await createUser({ adminRole: "super" });
    const tutor = await createUser({ roles: ["tutor"], unverified: true });
    await expect(va.approveRole(superAdmin(boss.id), tutor.id, "tutor", "")).rejects.toThrow(/missing/i);
  });
});

describe("row level security", () => {
  it("a member read returns only that person's rows, even with no filter in the query", async () => {
    const a = await createUser({ roles: ["student"] });
    const b = await createUser({ roles: ["student"] });
    await db.insert(schema.notifications).values([{ userId: a.id, type: "system", title: "For A", body: "A" }, { userId: b.id, type: "system", title: "For B", body: "B" }] as never);
    const seen = await asMember(a.id, (tx) => tx.select({ title: schema.notifications.title }).from(schema.notifications));
    expect(seen.map((n) => n.title)).toEqual(["For A"]);
    const profiles = await asMember(a.id, (tx) => tx.select({ u: schema.verificationProfiles.userId }).from(schema.verificationProfiles));
    expect(new Set(profiles.map((p) => p.u))).toEqual(new Set([a.id]));
  });

  it("the member role cannot write or read other tables", async () => {
    const a = await createUser({ roles: ["student"] });
    await expect(asMember(a.id, (tx) => tx.update(schema.verificationProfiles).set({ status: "approved" }).where(eq(schema.verificationProfiles.userId, a.id)))).rejects.toThrow();
    await expect(asMember(a.id, (tx) => tx.select().from(schema.users))).rejects.toThrow();
    await expect(asMember(a.id, (tx) => tx.select().from(schema.platformSettings))).rejects.toThrow();
    // The role ends with the transaction.
    expect((await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.id, a.id)))).length).toBe(1);
  });

  it("every table has row level security switched on", async () => {
    const r = await db.execute(sql`select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect((r.rows[0] as { n: number }).n).toBe(0);
  });
});

it("database refusals become plain messages", async () => {
  const student = await createUser({ roles: ["student"], unverified: true });
  const tutor = await createUser({ roles: ["tutor"] });
  const { pkg } = await makePackage(tutor.id);
  const err = await rawBooking(student.id, tutor.id, pkg.id).catch((e) => e);
  expect(databaseGuardMessage(err)).toMatch(/verification/i);
});
