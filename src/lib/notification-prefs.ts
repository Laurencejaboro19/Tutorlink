/**
 * Which in-app notifications also go out by email.
 *
 * Every `type` string passed to `notify()` is mapped to a category here. The map is
 * deliberately exhaustive and explicit: a type that is NOT listed stays in-app only
 * (`categoryForType` returns null and `emailEnabledFor` is false), so a new event can
 * never start emailing people just because somebody added a `notify()` call.
 *
 * Per-user overrides live in `users.emailPrefs` (jsonb, `{ "<category>": boolean }`).
 * An absent key means "use the category default".
 *
 * This module is shared by the server (notify/queue) and the settings UI, so it stays
 * free of database and server-only imports.
 */

export const CATEGORY_KEYS = ["bookings", "messages", "payments", "account", "learning", "rewards", "opportunities", "messages_admin"] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

export type CategoryMeta = {
  key: CategoryKey;
  label: string;
  description: string;
  /** Email default when the user has no stored preference for this category. */
  defaultOn: boolean;
  /** Push default, for people who have turned push on for a device. */
  pushDefault?: boolean;
};

/**
 * Settings-page metadata, in display order. Most default ON for email: each such category
 * carries something a person needs to know (a session, money, account access, a reward,
 * a moderation decision). Daily learning reminders and opportunities default OFF for email and
 * reach people in the app and by push instead. Newsletters are not here: they have their own
 * list and unsubscribe link (server/newsletter.ts), so leaving them never stops these.
 */
export const CATEGORIES: readonly CategoryMeta[] = [
  {
    key: "bookings",
    label: "Sessions and bookings",
    description: "Requests, confirmations, cancellations, reschedules, reminders and reviews.",
    defaultOn: true,
  },
  {
    key: "messages",
    label: "Messages from tutors and students",
    description: "New chat messages and price offers. At most one every ten minutes for each conversation.",
    defaultOn: false,
  },
  {
    key: "payments",
    label: "Payments, payouts and plans",
    description: "Payment results, refunds, payouts, earnings, credits and subscription changes.",
    defaultOn: true,
  },
  {
    key: "account",
    label: "Account and verification",
    description: "Verification decisions, admin access changes and account security.",
    defaultOn: true,
  },
  {
    key: "learning",
    label: "TutorLink 365 reminders",
    description: "Morning and evening streak reminders, and news about streak protection.",
    defaultOn: false,
  },
  {
    key: "rewards",
    label: "Rewards and referrals",
    description: "Learning milestones, referral milestones, challenge results, leaderboard placements and reward decisions.",
    defaultOn: true,
  },
  {
    key: "opportunities",
    label: "Learning opportunities",
    description: "Competitions, scholarships, new resources and updates on rewards you redeemed.",
    defaultOn: false,
  },
  {
    key: "messages_admin",
    label: "Moderation and reports",
    description: "Outcomes of reports you sent or received, and decisions about your listing or challenges.",
    defaultOn: true,
  },
] as const;

/**
 * notification `type` → category. Keep in step with `grep -rn "notify(" src/server src/lib`.
 * Unlisted types are in-app only by design.
 */
export const TYPE_CATEGORIES: Readonly<Record<string, CategoryKey>> = {
  // bookings — the session itself
  "booking.confirmed": "bookings",
  "booking.cancelled": "bookings",
  "booking.completed": "bookings",
  "booking.dispute_resolved": "bookings",
  "booking.reminder": "bookings",
  "booking.rescheduled": "bookings",
  "review.new": "bookings",

  // messages: chat and offers
  "chat.message": "messages",
  "chat.offer": "messages",

  // learning: TutorLink 365
  "streak.morning": "learning",
  "streak.evening": "learning",
  "streak.protected": "learning",
  "achievement.milestone": "rewards",
  "achievement.badge": "rewards",
  "opportunity.new": "opportunities",
  "opportunity.update": "opportunities",

  // learning materials
  "product.bought": "payments",
  "product.sold": "payments",
  "product.payment_failed": "payments",
  "product.refunded": "payments",
  "product.delivery": "payments",
  "product.review": "account",
  "product.issue": "payments",

  // payments — money in, money out, plans
  "booking.payment_failed": "payments", // payment outcome, not a schedule change
  "refund.completed": "payments",
  "refund.rejected": "payments",
  "payout.requested": "payments",
  "payout.approved": "payments",
  "payout.rejected": "payments",
  "payout.completed": "payments",
  "payout.failed": "payments",
  "credit.adjustment": "payments",
  "subscription.active": "payments",
  "subscription.failed": "payments",
  "subscription.cancelled": "payments",
  "subscription.expired": "payments",
  "subscription.promo": "payments",

  // account — access, identity, security
  "account.reinstated": "account",
  "account.admin": "account",
  "account.identity_change": "account",
  "file.infected": "account",
  "payout.bank_changed": "payments",
  "verification.identity": "account",
  "verification.qualification": "account",
  "verification.decided": "account",
  "verification.approved": "account",
  "verification.needs_info": "account",
  "verification.suspended": "account",
  "verification.expired": "account",
  "verification.expiring": "account",

  // rewards — referrals, leaderboards, reward decisions
  "referral.milestone": "rewards",
  "reward.leaderboard": "rewards",
  "reward.paid": "rewards",
  "reward.rejected": "rewards",
  "reward.tutor_engagement": "rewards",
  "reward.tutor_rejected": "rewards",

  // moderation — reports and decisions about your content or listing
  "report.new": "messages_admin",
  "report.closed": "messages_admin",
  "listing.removed": "messages_admin",
  "challenge.reviewed": "messages_admin",
  "challenge.archived": "messages_admin",
};

const META_BY_KEY = new Map<CategoryKey, CategoryMeta>(CATEGORIES.map((c) => [c.key, c]));

export function categoryMeta(key: CategoryKey): CategoryMeta {
  const meta = META_BY_KEY.get(key);
  if (!meta) throw new Error(`Unknown notification category: ${key}`);
  return meta;
}

/** The category for a notification type, or null when the type is in-app only. */
export function categoryForType(type: string): CategoryKey | null {
  return TYPE_CATEGORIES[type] ?? null;
}

export function isCategoryKey(value: unknown): value is CategoryKey {
  return typeof value === "string" && (CATEGORY_KEYS as readonly string[]).includes(value);
}

/** Does this user want email for this category? Stored preference, else the default. */
export function categoryEnabledFor(user: { emailPrefs?: Record<string, boolean> | null }, key: CategoryKey): boolean {
  const stored = user.emailPrefs?.[key];
  return typeof stored === "boolean" ? stored : categoryMeta(key).defaultOn;
}

/** Should this notification type be emailed to this user? Uncategorised ⇒ never. */
export function emailEnabledFor(user: { emailPrefs?: Record<string, boolean> | null }, type: string): boolean {
  const key = categoryForType(type);
  return key ? categoryEnabledFor(user, key) : false;
}

/** Push goes to devices the person registered, for categories they have not switched off. */
export function pushCategoryOn(user: { pushPrefs?: Record<string, boolean> | null }, key: CategoryKey): boolean {
  const stored = user.pushPrefs?.[key];
  return typeof stored === "boolean" ? stored : (categoryMeta(key).pushDefault ?? true);
}
export function pushEnabledFor(user: { pushPrefs?: Record<string, boolean> | null }, type: string): boolean {
  const key = categoryForType(type);
  return key ? pushCategoryOn(user, key) : false;
}
export function effectivePushPrefs(user: { pushPrefs?: Record<string, boolean> | null }): Record<CategoryKey, boolean> {
  const out = {} as Record<CategoryKey, boolean>;
  for (const c of CATEGORIES) out[c.key] = pushCategoryOn(user, c.key);
  return out;
}

/** Current effective settings for the preferences UI. */
export function effectivePrefs(user: { emailPrefs?: Record<string, boolean> | null }): Record<CategoryKey, boolean> {
  const out = {} as Record<CategoryKey, boolean>;
  for (const c of CATEGORIES) out[c.key] = categoryEnabledFor(user, c.key);
  return out;
}
