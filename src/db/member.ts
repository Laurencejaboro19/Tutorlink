import "server-only";
import { sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { MEMBER_ROLE } from "./row-security";

let ready: Promise<boolean> | null = null;

/** Can this connection switch to the restricted role? Asked once per server instance. */
export function rowSecurityReady(): Promise<boolean> {
  ready ??= db
    .execute(sql`select exists (select 1 from pg_roles where rolname = ${MEMBER_ROLE}) and pg_has_role(current_user, ${MEMBER_ROLE}, 'member') as ok`)
    .then((r) => !!(r.rows[0] as { ok?: boolean })?.ok)
    .catch(() => {
      ready = null;
      return false;
    });
  return ready;
}

/**
 * Run private reads as the signed-in person, with Row Level Security applied by the database
 * (see db/row-security.ts). Read-only: the role has no write privileges. Queries should keep
 * their own user filter; this is the net underneath.
 */
export async function asMember<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const switchRole = await rowSecurityReady();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    if (switchRole) await tx.execute(sql.raw(`set local role ${MEMBER_ROLE}`));
    return fn(tx);
  });
}
