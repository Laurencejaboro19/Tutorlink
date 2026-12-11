import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

declare global {
  var __tutorlinkPool: Pool | undefined;
}

/**
 * TLS is configured through the `ssl` option below, so the URL's own `sslmode` /
 * `channel_binding` parameters are dropped: pg >= 8.20 warns on every cold start that
 * `sslmode=require` will change meaning in pg 9, and the explicit option makes the
 * behaviour independent of that change.
 */
function withoutSslMode(url: string) {
  try {
    const u = new URL(url);
    u.searchParams.delete("sslmode");
    u.searchParams.delete("channel_binding");
    return u.toString();
  } catch {
    return url;
  }
}

function createPool() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return new Pool({
    connectionString: withoutSslMode(url),
    max: process.env.NODE_ENV === "production" ? 5 : 10,
    ssl: /sslmode=require|neon\.tech|supabase\.co|vercel-storage/.test(url) ? { rejectUnauthorized: false } : undefined,
  });
}

// Reuse the pool across hot reloads / serverless invocations in the same process.
const pool = global.__tutorlinkPool ?? createPool();
if (process.env.NODE_ENV !== "production") global.__tutorlinkPool = pool;

export const db = drizzle(pool, { schema, casing: "snake_case" });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export { schema, pool };
