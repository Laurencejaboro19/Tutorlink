import type { Pool } from "pg";

/**
 * Before a migration changes tables that already hold people's records, those tables are copied
 * inside the same database, into a schema of their own that nothing in the app can read. Runs at
 * each release and does nothing once the copy exists. A copy older than 60 days is dropped, so
 * details of closed accounts do not stay behind for ever.
 */
const COPIES = [{ schema: "backup_before_0019", tables: ["users", "one_time_tokens"], until: { table: "users", column: "pending_email" } }] as const;
const KEEP_DAYS = 60;

export async function backUpBeforeMigrations(pool: Pick<Pool, "query">): Promise<string[]> {
  const log: string[] = [];
  for (const c of COPIES) {
    const { rows: [s] } = await pool.query(
      `select to_regclass('public.${c.until.table}') is not null as live,
              exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2) as migrated,
              exists (select 1 from pg_namespace where nspname = $3) as copied`,
      [c.until.table, c.until.column, c.schema],
    );
    if (s.copied) {
      const { rows: [age] } = await pool.query(`select taken_at < now() - interval '${KEEP_DAYS} days' as old from "${c.schema}".about`);
      if (age?.old && s.migrated) {
        await pool.query(`drop schema "${c.schema}" cascade`);
        log.push(`${c.schema}: past ${KEEP_DAYS} days, removed`);
      }
      continue;
    }
    if (!s.live || s.migrated) continue;
    // One statement list, one transaction: either the whole copy is there or none of it.
    await pool.query(
      `begin; create schema "${c.schema}"; create table "${c.schema}".about as select now() as taken_at; ${c.tables.map((t) => `create table "${c.schema}"."${t}" as table public."${t}"; `).join("")} revoke all on schema "${c.schema}" from public; commit;`,
    );
    for (const t of c.tables) {
      const { rows: [n] } = await pool.query(`select (select count(*) from public."${t}")::int as live, (select count(*) from "${c.schema}"."${t}")::int as copy`);
      if (n.live !== n.copy) throw new Error(`Copy of ${t} is not complete (${n.copy} of ${n.live}). Nothing has been changed.`);
      log.push(`${c.schema}.${t}: ${n.copy} row(s) copied`);
    }
  }
  return log;
}
