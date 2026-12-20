import { Alert } from "@/components/ui";
import { getCurrentSession } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { StepUpForm } from "./step-up-form";

/**
 * Shown on pages whose actions need a fresh two-step confirmation (admins, settings,
 * emergency, plan pricing). One correct code unlocks those actions for a few minutes.
 */
/** Whole minutes left in the step-up window (0 = expired or never confirmed). */
function minutesLeft(at: Date | null, windowMinutes: number) {
  if (!at) return 0;
  const ms = windowMinutes * 60_000 - (Date.now() - at.getTime());
  return ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : 0;
}

export async function StepUpBanner({ returnTo }: { returnTo: string }) {
  const current = await getCurrentSession();
  if (!current?.user.mfaEnabledAt) {
    return (
      <Alert tone="warning" className="mb-6" title="Two-step sign-in is off">
        Changes on this page are safer with two-step sign-in. <a href="/security/two-step" className="font-semibold underline">Set it up</a>.
      </Alert>
    );
  }
  const minutes = await getSetting("security.step_up_minutes");
  const left = minutesLeft(current.session.mfaVerifiedAt, minutes);
  if (left > 0) {
    return (
      <p className="mb-6 inline-flex items-center gap-2 rounded-full bg-success-100 px-3 py-1 text-xs font-semibold text-success-600" role="status">
        <span aria-hidden="true">●</span> Confirmed with two-step code · about {left} min left
      </p>
    );
  }
  return (
    <div className="tl-card mb-6 animate-rise border-warning-200 p-4">
      <p className="text-sm font-semibold text-ink-900">Confirm it&apos;s you</p>
      <p className="mb-3 mt-1 text-sm text-ink-500">Changes here are sensitive. Enter your current two-step code to unlock them for {minutes} minutes.</p>
      <StepUpForm returnTo={returnTo} />
    </div>
  );
}
