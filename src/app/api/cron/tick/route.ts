import { runCronJob } from "@/lib/cron";
import { localParts, platformDay } from "@/lib/time";
import { expireHolds } from "@/server/bookings";
import { buildDailyChallenges } from "@/server/daily-challenge";
import { deliveryRound } from "@/server/deliveries";
import { flushEmailQueue } from "@/server/email-queue";
import { autoProtectStreaks } from "@/server/engagement";
import { flushNewsletters, startDueCampaigns } from "@/server/newsletter";
import { runAutomations } from "@/server/newsletter-automations";
import { retryIdentityChecks } from "@/server/identity-checks";
import { reconcileOpenPayments } from "@/server/payments";
import { reconcilePayouts } from "@/server/payouts";
import { expireProductOrders } from "@/server/product-orders";
import { flushPushQueue } from "@/server/push";
import { sendSessionReminders, sendStreakReminders } from "@/server/reminders";
import { scanBacklog } from "@/server/scanning";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Every 15 minutes (vercel.json → schedules). Time-of-day work lives here because the daily job
 * runs only once. Each quarter hour has its own run key, so a retry never repeats it, and each
 * step has its own guard against doing the same thing twice.
 */
export async function GET(req: Request) {
  const now = new Date();
  const { minute } = localParts(now);
  const slot = Math.floor(minute / 15);
  return runCronJob(req, "tick", `tick:${platformDay(now)}:${slot}`, async () => {
    const outcome: Record<string, unknown> = {};
    const steps: [string, () => Promise<unknown>][] = [
      // Every time, because it does nothing once today's and tomorrow's are there.
      ["dailyChallenges", () => buildDailyChallenges(now)],
      ...(slot < 4 ? ([["protected", () => autoProtectStreaks(now)]] as [string, () => Promise<unknown>][]) : []),
      ["payments", () => reconcileOpenPayments()],
      ["payouts", () => reconcilePayouts()],
      ["identityChecks", () => retryIdentityChecks()],
      ["virusScans", () => scanBacklog()],
      ["expiredHolds", expireHolds],
      ["expiredOrders", () => expireProductOrders(now)],
      ["deliveries", () => deliveryRound(now)],
      ["sessionReminders", () => sendSessionReminders(now)],
      ["reminders", () => sendStreakReminders(now)],
      ["push", () => flushPushQueue()],
      ["emails", () => flushEmailQueue({ limit: 40 })],
      ["automations", () => runAutomations(now)],
      ["campaigns", () => startDueCampaigns(now)],
      ["newsletters", () => flushNewsletters({ now })],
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
