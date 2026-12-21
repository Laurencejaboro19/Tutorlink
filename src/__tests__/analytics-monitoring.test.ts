import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createUser, truncateAll } from "./setup";

const { db } = await import("@/db");
const schema = await import("@/db/schema");
const { analyticsSummary, analyticsCsv } = await import("@/server/analytics");
const { healthChecks, sendHealthAlerts } = await import("@/server/monitoring");
const { addWard } = await import("@/server/learners");

beforeEach(truncateAll);

describe("analytics", () => {
  it("counts people by role and refuses admins without analytics.view", async () => {
    const analyst = await createUser({ adminRole: "analyst" });
    await createUser({ roles: ["student"] });
    await createUser({ roles: ["tutor"] });
    const parent = await createUser({ roles: ["student"] });
    await addWard(parent.id, { fullName: "Kid", relationship: "parent" });
    const a = await analyticsSummary({ id: analyst.id, adminRole: "analyst" }, 30);
    expect(a.people.students).toBeGreaterThanOrEqual(2);
    expect(a.people.tutors).toBe(1);
    expect(a.people.guardians).toBe(1);
    expect(a.people.wards).toBe(1);
    expect(a.daily).toHaveLength(30);
    await expect(analyticsSummary({ id: analyst.id, adminRole: "support" }, 30)).rejects.toThrow();
  });

  it("CSV quotes every cell, neutralises formulas and leaves money out when asked", async () => {
    const analyst = await createUser({ adminRole: "analyst" });
    // Subjects are reference data that tests share, so add a throwaway one and remove it after.
    const [subj] = await db.insert(schema.subjects).values({ slug: "csv-injection-test", name: '=HYPERLINK("x")', category: "Test" }).returning();
    const tutor = await createUser({ roles: ["tutor"] });
    await db.insert(schema.tutorSubjects).values({ tutorId: tutor.id, subjectId: subj.id, levels: ["senior_secondary"] });
    let a;
    try {
      a = await analyticsSummary({ id: analyst.id, adminRole: "analyst" }, 7);
    } finally {
      await db.delete(schema.tutorSubjects).where(eq(schema.tutorSubjects.subjectId, subj.id));
      await db.delete(schema.subjects).where(eq(schema.subjects.id, subj.id));
    }
    const withMoney = analyticsCsv(a, true);
    const without = analyticsCsv(a, false);
    expect(withMoney).toContain('"money_ngn","commission"');
    expect(without).not.toContain("money_ngn");
    expect(withMoney).not.toMatch(/(^|,)"=/m);
    expect(withMoney).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe("monitoring", () => {
  it("reports checks and alerts security monitors once a day", async () => {
    const sec = await createUser({ adminRole: "security" });
    const support = await createUser({ adminRole: "support" });
    const checks = await healthChecks();
    expect(checks.find((c) => c.key === "db")?.status).toBe("ok");
    // The test environment has no Flutterwave key, so at least that check fails and an alert goes out.
    const sent = await sendHealthAlerts();
    expect(sent).toBeGreaterThanOrEqual(1);
    await sendHealthAlerts();
    const forSec = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, sec.id));
    expect(forSec.filter((n) => n.type === "ops.health_alert")).toHaveLength(1);
    const forSupport = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, support.id));
    expect(forSupport.filter((n) => n.type === "ops.health_alert")).toHaveLength(0);
  });
});
