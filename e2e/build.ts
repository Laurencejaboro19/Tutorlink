/** Prepares the browser-test database and builds the site against it: npm run e2e:build */
import "./env";
import { execSync } from "node:child_process";

for (const cmd of ["node scripts/vision-assets.mjs", "npx tsx src/db/migrate.ts", "npx tsx src/db/seed.ts", "npx next build"]) execSync(cmd, { stdio: "inherit" });
