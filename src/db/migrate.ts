import { migrate } from "drizzle-orm/node-postgres/migrator";
import { backUpBeforeMigrations } from "./backup";
import { db, pool } from "./index";
import { applyRowSecurity } from "./row-security";

async function main() {
  for (const line of await backUpBeforeMigrations(pool)) console.log("backup:", line);
  await migrate(db, { migrationsFolder: "./drizzle" });
  // A database that refuses to create the restricted role still works: the app's own checks
  // stay in force and the Platform health page says so.
  await applyRowSecurity(pool)
    .then((r) => console.log(`row security on for ${r.tables} tables, ${r.policies} member policies`))
    .catch((e) => console.warn("row security could not be applied:", e instanceof Error ? e.message : e));
  await pool.end();
  console.log("migrations applied");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
