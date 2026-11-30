/**
 * Query benchmark against a realistically sized database. Not a test; run by hand:
 *   DATABASE_URL=postgres://…/tutorlink_load npx tsx --require ./scripts/server-only-shim.cjs scripts/bench.ts
 * Reports the median and p95 of each hot read so a regression is visible as a number.
 */
import { pool } from "../src/db";
import { searchTutors } from "../src/server/search";
import { ensureOpenCycle, liveStandings } from "../src/server/leaderboards";

async function bench(label: string, runs: number, fn: () => Promise<unknown>) {
  await fn(); // warm
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = process.hrtime.bigint();
    await fn();
    ms.push(Number(process.hrtime.bigint() - t) / 1e6);
  }
  ms.sort((a, b) => a - b);
  const p = (q: number) => ms[Math.min(ms.length - 1, Math.floor(ms.length * q))];
  console.log(`${label.padEnd(52)} median ${p(0.5).toFixed(0).padStart(5)} ms   p95 ${p(0.95).toFixed(0).padStart(5)} ms`);
  return p(0.95);
}

async function main() {
  const worst: [string, number][] = [];
  const add = async (l: string, n: number, f: () => Promise<unknown>) => worst.push([l, await bench(l, n, f)]);

  await add("search: no filters, page 1", 20, () => searchTutors({ page: 1 }));
  await add("search: no filters, page 20", 20, () => searchTutors({ page: 20 }));
  await add("search: subject", 20, () => searchTutors({ subject: 1 }));
  await add("search: subject + state + online", 20, () => searchTutors({ subject: 1, state: 25, format: "online" }));
  await add("search: physical in an LGA", 20, () => searchTutors({ format: "physical", lga: 100 }));
  await add("search: price band + rating + verified", 20, () => searchTutors({ minPrice: "5000", maxPrice: "20000", minRating: 4, verified: true }));
  await add("search: sort=price_asc", 20, () => searchTutors({ sort: "price_asc" }));
  await add("search: sort=rating, page 10", 20, () => searchTutors({ sort: "rating", page: 10 }));

  const cycle = await ensureOpenCycle();
  await add("leaderboard: nationwide top 50", 15, () => liveStandings({ scope: "nationwide", cycleId: cycle.id }));
  await add("leaderboard: by state", 15, () => liveStandings({ scope: "state", scopeKey: "25", cycleId: cycle.id }));

  console.log("\nSlowest by p95:");
  for (const [l, v] of worst.sort((a, b) => b[1] - a[1]).slice(0, 3)) console.log(`  ${v.toFixed(0)} ms  ${l}`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
