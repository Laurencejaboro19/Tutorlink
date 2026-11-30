/**
 * DEMO/QA ACCOUNTS — never run in tests or production.
 *
 *   set -a; . ./.env.local; set +a; npx tsx --require ./scripts/server-only-shim.cjs scripts/qa-users.ts
 *
 * Creates one student, one student+tutor and one super-admin account so every
 * workspace can be walked by hand or by a browser crawl. Password: Passw0rd123.
 * Idempotent: skips accounts whose email already exists.
 */
import { eq } from "drizzle-orm";
import { hash } from "@node-rs/argon2";
import { db, pool } from "../src/db";
import { cities, tutorProfiles, users } from "../src/db/schema";

if (process.env.NODE_ENV === "production" || /_test\b/.test(process.env.DATABASE_URL ?? "")) {
  throw new Error("Refusing to seed QA accounts into production or the test database.");
}

async function mk(email: string, name: string, roles: { s?: boolean; t?: boolean; admin?: "super" }) {
  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) return console.log("exists  ", email);
  const city = await db.query.cities.findFirst({ where: eq(cities.name, "Ugbowo") });
  const [u] = await db
    .insert(users)
    .values({
      email,
      fullName: name,
      displayName: name.split(" ")[1] ?? name,
      passwordHash: await hash("Passw0rd123", { memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      isStudent: !!roles.s,
      isTutor: !!roles.t,
      adminRole: roles.admin ?? null,
      onboardingStep: "complete",
      emailVerifiedAt: new Date(),
      phone: "+2348031234567",
      stateId: city ? undefined : undefined,
      lgaId: city?.lgaId,
      cityId: city?.id,
    })
    .returning();
  if (roles.t) await db.insert(tutorProfiles).values({ userId: u.id }).onConflictDoNothing();
  console.log("created ", email, u.id);
}

async function main() {
  await mk("qa.student@tutorlink.local", "QA Student", { s: true });
  await mk("qa.both@tutorlink.local", "QA Both", { s: true, t: true });
  await mk("qa.admin@tutorlink.local", "QA Admin", { s: true, t: true, admin: "super" });
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
