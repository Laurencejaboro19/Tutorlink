import { eq } from "drizzle-orm";
import { db } from "@/db";
import { platformSettings } from "@/db/schema";

/**
 * Platform configuration with safe defaults. Values live in platform_settings
 * (editable by super admins, audited). Commercial policies the product owner has
 * not yet fixed are listed here so they are explicit rather than hard-coded.
 */
export const settingDefaults = {
  // Bookings
  "booking.hold_minutes": 20, // reservation hold while the student pays
  "booking.min_lead_hours": 2, // earliest a session can start after booking
  "booking.max_days_ahead": 60,
  "booking.free_cancel_hours": 24, // student cancels ≥ this early → full refund eligible
  "booking.late_cancel_refund_pct": 50, // student cancels inside the window → partial
  "booking.tutor_cancel_penalty_strikes": 3,
  "booking.auto_complete_hours": 48, // auto-mark completed if nobody disputes
  "booking.review_window_days": 14,

  // Plans
  "plans.free_max_published_packages": 3,

  // Payments
  "payments.processing_fee_pct": 1.4, // Flutterwave local card fee (documented; deducted from platform side)
  "payments.processing_fee_cap_ngn": 2000,
  "payments.refund_fee_policy": "platform_absorbs", // or "deduct_from_refund"

  // Referrals
  "referral.student_verified_ngn": 500,
  "referral.student_first_session_ngn": 500,
  "referral.tutor_paid_upgrade_ngn": 1000,
  "referral.tutor_five_sessions_ngn": 2000,
  "referral.min_qualifying_session_ngn": 2000, // sessions below this do not count as "qualifying"
  "referral.credit_expiry_days": 180,

  // Credits
  "newsletter.require_opt_in": true, // only people who said yes get promotional email
  "newsletter.require_approval": true, // staff other than the Super Admin need someone else's approval
  "newsletter.daily_cap": 300, // newsletters sent in any 24 hours
  "newsletter.per_run": 40, // newsletters sent every 15 minutes
  "credits.max_redeem_pct_of_booking": 50, // credits can cover at most this % of a booking

  // Marketplace and TutorLink Originals (commission comes from the seller's plan, see subscription_plans)
  "marketplace.min_price_ngn": 200,
  "marketplace.max_price_ngn": 100000,
  "marketplace.fee_bearer": "platform", // who pays the card processing fee: platform or seller
  "marketplace.hold_days": 7, // days before a seller can withdraw what a sale earned
  "marketplace.refund_days": 14, // days in which a buyer can report a problem
  "marketplace.send_days": 5, // days a seller has to send a printed order before both sides are told it is late
  "marketplace.arrive_days": 14, // days after sending when an order counts as arrived if the buyer says nothing
  "marketplace.lapse_grace_days": 7, // days listings stay on sale after Premium+ ends
  "marketplace.credit_pct": 0, // share of a tutor's product that credits can pay
  "originals.credit_pct": 50, // share of a TutorLink Original that credits can pay
  "originals.imprint": "TutorLink Publishing",

  // Challenges
  "challenge.default_time_limit_seconds": 600,
  "challenge.default_max_attempts": 1,
  "challenge.daily_cutoff_timezone": "Africa/Lagos",
  "challenge.max_attempts_per_user_per_day": 10, // anti-abuse

  // TutorLink 365 (milestones, badges, rewards and games have their own tables; see Admin → TutorLink 365)
  "engagement.auto_daily_challenge": true, // build an official challenge per level every day from the reviewed question bank
  "engagement.daily_questions": 5,
  "engagement.min_answered_pct": 60, // share of questions answered before a challenge counts as a learning day
  "engagement.game_pass_pct": 50, // share of a game round to get right before it counts
  "engagement.games_per_day": 10, // rounds of each game per person per day
  "engagement.protection_min_streak": 3, // streak needed before a token can be used
  "engagement.protection_per_month": 2, // tokens a person can use per calendar month
  "engagement.protection_max_balance": 3, // tokens a person can hold
  "engagement.leaderboards_enabled": true,
  "engagement.leaderboard_size": 50,
  "engagement.reminders_enabled": true,
  "engagement.morning_hour": 8, // default reminder hours, in each person's own timezone
  "engagement.evening_hour": 19,

  // Leaderboards & rewards
  "leaderboard.cycle_days": 30,
  "leaderboard.top_n": 10,
  "leaderboard.reward_ngn": 5000,
  "leaderboard.cash_requires_active_subscription": true, // student must have had an active paid plan?… see README: students have no plan; rule below
  "leaderboard.cash_requires_paid_session_in_cycle": true,
  "leaderboard.cash_min_paid_session_ngn": 2000,
  "leaderboard.min_attempts_for_eligibility": 5,
  "leaderboard.cycle_budget_ngn": 50000,

  // Tutor engagement rewards
  "tutor_reward.min_unique_participants": 10,
  "tutor_reward.min_completion_rate_pct": 40,

  // Ranking (see lib/ranking.ts)
  "ranking.bayesian_prior_rating": 4.2,
  "ranking.bayesian_prior_weight": 5,
  "ranking.new_tutor_boost_days": 30,
  "ranking.new_tutor_boost": 0.15,

  // Payouts
  "payouts.min_amount_ngn": 5000,
  "payouts.require_admin_approval": true,

  // Safety
  "safety.minimum_age": 18, // accounts are for adults; guardians book for minors (see README)

  // Verification (see server/access.ts; which checks each role needs is in Admin → Verification → Rules)
  "verification.valid_days": 730, // how long an approval lasts before the person verifies again
  "verification.frame_retention_days": 30, // camera pictures are deleted this many days after a decision
  "verification.document_retention_days": 365, // identity document files are deleted this many days after a decision

  // Outside services (Admin → Outside services). Each also needs its keys in the deployment settings.
  "service.sms_on": false, // confirm phone numbers with a code sent by text message
  "service.identity_on": false, // check a NIN against the national record and match faces
  "service.liveness_on": false, // certified or automatic live-person check
  "service.scan_on": false, // virus scan of uploads
  "sms.daily_cap": 200, // text messages sent in any 24 hours, so a fault or an attack cannot empty the account
  "identity.liveness_min": 90, // live-person score, out of 100, that counts as a pass
  "identity.face_min": 90, // face match score, out of 100, that counts as a pass
  "identity.auto_accept": true, // accept the identity step when every automatic check passes (final approval stays with staff)
  "scan.max_mb": 10, // biggest file sent to the scanner

  // Security
  "security.admin_mfa_required": true, // admins must use two-step sign-in (TOTP) to open the admin area
  "security.step_up_minutes": 15, // how long a two-step confirmation covers sensitive admin actions

  // Emergency controls (Super Admin → Emergency). All off by default; every change is audited.
  "emergency.payments_disabled": false, // no new checkouts; verifications of payments already made still apply
  "emergency.premium_frozen": false, // no new premium activations (paid, granted or code)
  "emergency.registrations_closed": false,
  "emergency.maintenance_mode": false, // non-admins see a maintenance notice and cannot make changes
  "emergency.maintenance_message": "",
  "emergency.disabled_features": "", // comma-separated: bookings, challenges, marketplace, messaging, referrals, uploads
} as const;

export type SettingKey = keyof typeof settingDefaults;
export type SettingValue<K extends SettingKey> = (typeof settingDefaults)[K];

const cache = new Map<string, { value: unknown; at: number }>();
const TTL_MS = 30_000;

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as SettingValue<K>;
  const row = await db.query.platformSettings.findFirst({ where: eq(platformSettings.key, key) });
  const value = (row?.value ?? settingDefaults[key]) as SettingValue<K>;
  cache.set(key, { value, at: Date.now() });
  return value;
}

export async function getSettings<K extends SettingKey>(keys: K[]): Promise<{ [P in K]: SettingValue<P> }> {
  const out = {} as { [P in K]: SettingValue<P> };
  for (const k of keys) out[k] = await getSetting(k);
  return out;
}

export async function setSetting(key: SettingKey, value: unknown, updatedBy: string | null) {
  await db
    .insert(platformSettings)
    .values({ key, value: value as object, updatedBy, updatedAt: new Date() })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value: value as object, updatedBy, updatedAt: new Date() } });
  cache.delete(key);
}

export function clearSettingsCache() {
  cache.clear();
}
