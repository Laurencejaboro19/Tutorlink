import { sql } from "drizzle-orm";
import type { db } from "./index";

type Exec = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Says, for the rest of this transaction, on whose authority an admin role is about to change. The
 * database checks the claim itself (trigger tl_users_admin_role) and refuses anything else, so a new
 * piece of code cannot hand out admin access by mistake.
 */
export async function allowAdminChange(tx: Exec, by: "setup" | "invite" | { superAdmin: string }) {
  await tx.execute(sql`select set_config('app.admin_change', ${typeof by === "string" ? by : by.superAdmin}, true)`);
}
