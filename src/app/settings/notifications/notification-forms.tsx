"use client";

import { ActionForm } from "@/components/action-form";
import { Checkbox } from "@/components/ui";
import { CATEGORIES, type CategoryKey } from "@/lib/notification-prefs";
import { updateEmailPrefsAction } from "@/server/account-actions";
import { newsletterChoiceAction } from "@/server/newsletter-actions";

type Prefs = Record<CategoryKey, boolean>;
const COLS = "grid grid-cols-[1fr_repeat(3,48px)] items-center sm:grid-cols-[1fr_repeat(3,64px)]";

export function NotificationForm({ inApp, email, push, emailWorks, isTutor }: { inApp: Prefs; email: Prefs; push: Prefs; emailWorks: boolean; isTutor: boolean }) {
  // Plans are for tutors. Their choice is still sent, so saving never changes it behind their back.
  const shown = CATEGORIES.filter((c) => c.key !== "plans" || isTutor);
  return (
    <ActionForm action={updateEmailPrefsAction} className="px-5 pb-5" submitLabel="Save notifications">
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-ink-200">
        <div className={`${COLS} bg-ink-50 px-3 py-2 text-center text-xs font-semibold text-ink-600`} aria-hidden="true">
          <span />
          <span>App</span>
          <span>Email</span>
          <span>Push</span>
        </div>
        {shown.map((c) => (
          <div key={c.key} className={`${COLS} border-t border-ink-100 px-3 pt-1 pb-3`}>
            <span className="pr-2 text-sm font-medium text-ink-900">{c.label}</span>
            <Box name={`app_${c.key}`} on={inApp[c.key]} label={`App: ${c.label}`} locked={c.essential} />
            <Box name={c.key} on={email[c.key]} label={`Email: ${c.label}`} locked={c.essential} />
            <Box name={`push_${c.key}`} on={push[c.key]} label={`Push: ${c.label}`} />
            <span className="col-span-full text-xs text-ink-500 sm:pr-48">
              {c.description}
              {c.essential && " App and email always stay on."}
            </span>
          </div>
        ))}
      </div>
      {CATEGORIES.filter((c) => !shown.includes(c)).map((c) => (
        <span key={c.key} hidden>
          {inApp[c.key] && <input type="hidden" name={`app_${c.key}`} value="on" />}
          {email[c.key] && <input type="hidden" name={c.key} value="on" />}
          {push[c.key] && <input type="hidden" name={`push_${c.key}`} value="on" />}
        </span>
      ))}
      <p className="mt-3 text-xs text-ink-500">{emailWorks ? "Emails go out within about 15 minutes. Push reaches the devices you turn on below." : "Email is not set up on this site yet. Your choices are saved and start working once it is."}</p>
    </ActionForm>
  );
}

function Box({ name, on, label, locked }: { name: string; on: boolean; label: string; locked?: boolean }) {
  return (
    <label className="flex h-11 items-center justify-center">
      <input type="checkbox" name={name} defaultChecked={on} disabled={locked} aria-label={label} className="h-5 w-5 accent-brand-600 disabled:opacity-60" />
    </label>
  );
}

export function NewsletterForm({ on }: { on: boolean }) {
  return (
    <ActionForm action={newsletterChoiceAction} submitLabel="Save" submitVariant="outline" className="px-5 pb-5">
      <Checkbox name="newsletter" defaultChecked={on} label="Send me the newsletter" />
    </ActionForm>
  );
}
