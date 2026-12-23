import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { flutterwaveConfigured, flutterwaveMode } from "@/server/flutterwave";

export const dynamic = "force-dynamic";

/** lastJob tells an outside monitor whether the 15 minute job is still running. */
export async function GET() {
  try {
    const { rows } = await db.execute<{ at: string | null }>(sql`select to_char(max(finished_at) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from cron_runs where error is null`);
    return NextResponse.json({ ok: true, db: "up", payments: flutterwaveConfigured() ? flutterwaveMode() : "unconfigured", lastJob: rows[0]?.at ?? null, time: new Date().toISOString() });
  } catch (e) {
    console.error("health check: database unreachable", e);
    return NextResponse.json({ ok: false, db: "down" }, { status: 503 });
  }
}
