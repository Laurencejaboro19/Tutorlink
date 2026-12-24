/** Rebuilds the browser-test accounts: npx tsx --require ./scripts/server-only-shim.cjs e2e/seed.ts */
import "./env";
import { hash } from "@node-rs/argon2";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { ACCOUNTS, PASSWORD, TOTP_SECRET, emailOf, tokenOf, type Role } from "./accounts";

async function main() {
  const { db, pool } = await import("../src/db");
  const { adminInvites, sessions, tutorProfiles, users, verificationProfiles } = await import("../src/db/schema");
  const { encryptSecret } = await import("../src/lib/crypto");
  await db.execute(sql`truncate users, admin_invites, rate_limits, learners cascade`);
  const city = await db.query.cities.findFirst();
  const passwordHash = await hash(PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const base = { passwordHash, emailVerifiedAt: new Date(), cityId: city?.id, lgaId: city?.lgaId };
  for (const role of Object.keys(ACCOUNTS) as Role[]) {
    const a = ACCOUNTS[role];
    const [u] = await db
      .insert(users)
      .values({ ...base, email: emailOf(role), fullName: a.name, displayName: a.name.split(" ")[0], isStudent: !!a.student, isTutor: !!a.tutor, isGuardian: !!a.guardian, adminRole: a.admin ?? null, onboardingStep: "complete", avatarUrl: role === "both" ? "/globe.svg" : null, phone: "+2348031234567", ...(a.admin ? { mfaSecret: encryptSecret(TOTP_SECRET), mfaEnabledAt: new Date() } : {}) })
      .returning();
    if (a.tutor) await db.insert(tutorProfiles).values({ userId: u.id });
    const until = new Date(Date.now() + 30 * 86_400_000);
    for (const r of [a.student && "student", a.tutor && "tutor"] as const) if (r) await db.insert(verificationProfiles).values({ userId: u.id, role: r, status: "approved", approvedAt: new Date(), expiresAt: until });
    // A ready-made session per role, plus spares for the sign-out tests.
    for (const n of ["", "-2", "-3", "-4"]) await db.insert(sessions).values({ userId: u.id, tokenHash: createHash("sha256").update(tokenOf(role) + n).digest("hex"), expiresAt: until, mfaVerifiedAt: a.admin ? new Date() : null, userAgent: "e2e" });
  }
  // Invited by email, account confirmed, but never finished setup.
  await db.insert(users).values({ ...base, email: "invited@e2e.local", fullName: "Ify Invited", onboardingStep: "location" });
  await db.insert(adminInvites).values({ email: "invited@e2e.local", role: "admin", source: "setup", expiresAt: new Date(Date.now() + 86_400_000) });
  await pool.end();
  console.log("Browser-test accounts ready.");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
