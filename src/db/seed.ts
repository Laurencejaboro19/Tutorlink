/**
 * Reference-data seed (idempotent). Safe to run on every deploy:
 *   npm run db:seed
 * Seeds Nigeria locations, subjects, exams, subscription plans. Never seeds demo
 * users or financial rows — see scripts/demo-data.ts for a clearly separate demo set.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db, pool } from "./index";
import { importSetupInvites } from "./invites";
import { AUTOMATIONS } from "../data/newsletters";
import { seedMoments } from "../server/moments-seed";
import { bankRows } from "../data/question-bank";
import { cities, courseCategories, educationLevels, exams, lgas, newsletterAutomations, questionBank, states, subjects, subscriptionPlans } from "./schema";
import { categoriesSeed, coursesSeed, educationLevelsSeed } from "./seed-data/catalogue";
import lgaData from "./seed-data/nigeria-lgas.json";
import { curatedCities, examsSeed, subjectsSeed } from "./seed-data/nigeria-cities";

export async function seedReferenceData() {
  // Starter questions for the daily challenge. Staff edits are kept: existing keys are not touched.
  await db.insert(questionBank).values(bankRows()).onConflictDoNothing({ target: questionBank.key });

  await seedMoments();
  await db.insert(newsletterAutomations).values(AUTOMATIONS).onConflictDoNothing({ target: newsletterAutomations.key });

  // States + LGAs
  for (const s of lgaData as { name: string; code: string; lgas: string[] }[]) {
    const [state] = await db
      .insert(states)
      .values({ name: s.name, code: s.code })
      .onConflictDoUpdate({ target: states.code, set: { name: s.name } })
      .returning();
    for (const lgaName of s.lgas) {
      const [lga] = await db
        .insert(lgas)
        .values({ stateId: state.id, name: lgaName })
        .onConflictDoUpdate({ target: [lgas.stateId, lgas.name], set: { name: lgaName } })
        .returning();
      const names = new Set<string>([lgaName, ...(curatedCities[`${s.name}|${lgaName}`] ?? [])]);
      for (const cityName of names) {
        await db.insert(cities).values({ lgaId: lga.id, name: cityName }).onConflictDoNothing();
      }
    }
  }

  // Course catalogue. Insert-only: admins own the catalogue after the first seed (renames,
  // moves, archiving and new courses made in Admin → Courses survive every deploy).
  const catIds = new Map<string, number>();
  for (const c of categoriesSeed) {
    const parentId = c.parent ? (catIds.get(c.parent) ?? null) : null;
    await db
      .insert(courseCategories)
      .values({ slug: c.slug, name: c.name, parentId, icon: c.icon ?? null, description: c.description ?? null, sortOrder: c.sortOrder })
      .onConflictDoNothing({ target: courseCategories.slug });
    const row = await db.query.courseCategories.findFirst({ where: eq(courseCategories.slug, c.slug) });
    if (row) catIds.set(c.slug, row.id);
  }
  const catNames = new Map(categoriesSeed.map((c) => [c.slug, c.name]));
  const legacy = new Map(subjectsSeed.map((s) => [s.slug, s]));
  for (const course of coursesSeed) {
    const categoryId = catIds.get(course.category) ?? null;
    await db
      .insert(subjects)
      .values({ slug: course.slug, name: legacy.get(course.slug)?.name ?? course.name, category: catNames.get(course.category) ?? "Other", categoryId, levels: course.levels ?? [], tags: course.tags ?? [] })
      .onConflictDoNothing({ target: subjects.slug });
    // Existing rows from before the catalogue: attach them to a category once, never move them again.
    if (categoryId) await db.update(subjects).set({ categoryId, category: catNames.get(course.category) ?? "Other", levels: course.levels ?? [] }).where(and(eq(subjects.slug, course.slug), isNull(subjects.categoryId)));
  }
  for (const s of subjectsSeed) {
    await db.insert(subjects).values(s).onConflictDoNothing({ target: subjects.slug });
  }
  for (const lv of educationLevelsSeed) {
    await db.insert(educationLevels).values(lv).onConflictDoNothing({ target: educationLevels.code });
  }
  for (const ex of examsSeed) {
    await db.insert(exams).values(ex).onConflictDoUpdate({ target: exams.slug, set: { name: ex.name } });
  }

  const plans = [
    { code: "free", name: "Free", monthlyFeeNgn: "0.00", commissionPct: "30.00", maxPublishedPackages: 3, visibilityBoost: "0.00", profileBoostEligible: false, analyticsTools: false, sortOrder: 0 },
    { code: "premium", name: "Premium", monthlyFeeNgn: "3000.00", commissionPct: "20.00", maxPublishedPackages: null, visibilityBoost: "0.05", profileBoostEligible: true, analyticsTools: true, sortOrder: 1 },
    { code: "premium_plus", name: "Premium+", monthlyFeeNgn: "12000.00", commissionPct: "10.00", maxPublishedPackages: null, visibilityBoost: "0.10", profileBoostEligible: true, analyticsTools: true, sortOrder: 2 },
  ] as const;
  for (const p of plans) {
    const existing = await db.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.code, p.code) });
    if (!existing) await db.insert(subscriptionPlans).values(p);
  }
}

if (process.argv[1]?.endsWith("seed.ts")) {
  seedReferenceData()
    .then(async () => {
      console.log("reference data seeded");
      const inv = await importSetupInvites().catch(() => null);
      if (inv) console.log(`admin invitations: ${inv.added} added, ${inv.accepted} accepted`);
      await pool.end();
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
