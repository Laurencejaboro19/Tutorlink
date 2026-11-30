import { runCronJob } from "@/lib/cron";
import { flushEmailQueue } from "@/server/email-queue";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Minute-resolution run key (UTC), e.g. `email:2026-11-30T14:05Z`. */
function runKey(now = new Date()) {
  return `email:${now.toISOString().slice(0, 16)}Z`;
}

/**
 * Sends queued notification emails. Unlike the other jobs this is not a once-a-day affair:
 * the run key carries the hour and minute, so `runCronJob`'s once-per-key contract still
 * stops two invocations racing in the same minute while letting the job run as often as the
 * schedule fires — every five minutes on a Vercel Pro plan. The Hobby plan only allows daily
 * crons, so `vercel.json` schedules this daily; see the README for the Pro schedule.
 *
 * Callable by hand with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  return runCronJob(req, "email", runKey(), () => flushEmailQueue({ limit: 200 }));
}
