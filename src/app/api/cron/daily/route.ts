import { runCronJob } from "@/lib/cron";
import { platformDay } from "@/lib/time";
import { autoCompleteSessions, expireHolds } from "@/server/bookings";
import { expireStaleAttempts } from "@/server/challenges";
import { eraseOldAddresses } from "@/server/deliveries";
import { flushEmailQueue } from "@/server/email-queue";
import { ensureOpenCycle } from "@/server/leaderboards";
import { expireStalePayments } from "@/server/payments";
import { recomputeAllRanks } from "@/server/ranking";
import { expireSubscriptions } from "@/server/subscriptions";
import { purgeServiceCalls } from "@/server/services";
import { verificationHousekeeping } from "@/server/verification";
import { expireAccess } from "@/server/access";
import { expireCredits } from "@/server/credits";
import { buildDailyChallenges } from "@/server/daily-challenge";
import { autoProtectStreaks } from "@/server/engagement";
import { cleanGames } from "@/server/games";
import { expireStaleOffers } from "@/server/chat";
import { finishDeletions } from "@/server/my-account";
import { sendHealthAlerts } from "@/server/monitoring";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Daily housekeeping (Vercel Cron, 02:00 UTC = 03:00 Lagos). Runs once per platform day;
 * a second call on the same day returns the recorded outcome. Each step is isolated so one
 * failure does not block the rest; failed steps are reported in the outcome.
 */
export async function GET(req: Request) {
  return runCronJob(req, "daily", `daily:${platformDay()}`, async () => {
    const outcome: Record<string, number | string | object> = {};
    const steps: [string, () => Promise<number | string | object>][] = [
      ["expiredHolds", expireHolds],
      ["autoCompletedSessions", autoCompleteSessions],
      ["expiredPayments", () => expireStalePayments()],
      ["expiredSubscriptions", expireSubscriptions],
      ["expiredAttempts", () => expireStaleAttempts()],
      ["cycle", async () => (await ensureOpenCycle()).id],
      ["ranksRecomputed", recomputeAllRanks],
      ["verification", verificationHousekeeping],
      ["serviceLog", purgeServiceCalls],
      ["access", expireAccess],
      ["oldAddresses", () => eraseOldAddresses()],
      ["expiredOffers", expireStaleOffers],
      ["expiredCredits", () => expireCredits()],
      ["dailyChallenges", () => buildDailyChallenges()],
      ["protectedStreaks", () => autoProtectStreaks()],
      ["oldGameRounds", cleanGames],
      ["closedAccounts", () => finishDeletions()],
      // Safety net for the 5-minute email job (and the only email run on a Hobby plan).
      ["emails", () => flushEmailQueue({ limit: 200 })],
      // Last, so it sees the outcome of the steps above on the next day's run.
      ["healthAlerts", sendHealthAlerts],
    ];
    for (const [key, fn] of steps) {
      try {
        outcome[key] = await fn();
      } catch (e) {
        outcome[`${key}Error`] = e instanceof Error ? e.message : String(e);
      }
    }
    return outcome;
  });
}
