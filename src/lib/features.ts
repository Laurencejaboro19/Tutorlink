import "server-only";
import { DomainError } from "./result";
import { getSetting } from "./settings";

/**
 * Emergency switches (Super Admin → Emergency). Services call these before doing work, so
 * a switch takes effect everywhere at once — not only where a button is hidden.
 * Settings are cached for 30 seconds per server instance (lib/settings.ts).
 */
export const SWITCHABLE_FEATURES = ["bookings", "challenges", "marketplace", "messaging", "referrals", "uploads"] as const;
export type SwitchableFeature = (typeof SWITCHABLE_FEATURES)[number];

export async function disabledFeatures(): Promise<Set<string>> {
  const raw = String((await getSetting("emergency.disabled_features")) ?? "");
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function featureEnabled(f: SwitchableFeature) {
  return !(await disabledFeatures()).has(f);
}

export async function maintenanceState(): Promise<{ on: boolean; message: string }> {
  const [on, message] = await Promise.all([getSetting("emergency.maintenance_mode"), getSetting("emergency.maintenance_message")]);
  return { on: Boolean(on), message: String(message || "") };
}

/** Throws a friendly error when the feature is switched off or the platform is in maintenance. */
export async function assertFeature(f: SwitchableFeature | "payments" | "registrations" | "premium", opts: { isAdmin?: boolean } = {}) {
  if (!opts.isAdmin && (await maintenanceState()).on) throw new DomainError("TutorLink-NG is in maintenance right now. Please try again shortly.", "maintenance");
  if (f === "payments") {
    if (await getSetting("emergency.payments_disabled")) throw new DomainError("Payments are paused for a short while. Nothing has been charged. Please try again later.", "payments_paused");
    return;
  }
  if (f === "registrations") {
    if (await getSetting("emergency.registrations_closed")) throw new DomainError("New sign-ups are paused for a short while. Please try again later.", "registrations_closed");
    return;
  }
  if (f === "premium") {
    if (await getSetting("emergency.premium_frozen")) throw new DomainError("Premium activations are paused for a short while. Please try again later.", "premium_frozen");
    return;
  }
  if (!(await featureEnabled(f))) throw new DomainError(`This feature (${f}) is temporarily switched off.`, "feature_disabled");
}
