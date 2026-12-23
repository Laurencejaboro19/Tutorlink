"use client";

import { ActionForm, FieldError } from "@/components/action-form";
import { LocationPicker } from "@/components/location-picker";
import { Card, CardHeader, Field, Input } from "@/components/ui";
import { PushToggle } from "@/components/push-toggle";
import { newsletterChoiceAction } from "@/server/newsletter-actions";
import { CATEGORIES, type CategoryKey } from "@/lib/notification-prefs";
import { changePasswordAction, deleteAccountAction } from "@/server/auth-actions";
import { updateContactAction, updateEmailPrefsAction } from "@/server/account-actions";
import { setLocationAction, setRoleAction } from "@/server/onboarding-actions";

export function AccountForms({
  states,
  user,
  locationText,
  emailPrefs,
  pushPrefs,
  push,
  newsletter,
  emailConfigured,
}: {
  states: { id: number; name: string }[];
  user: { displayName: string | null; phone: string | null; stateId: number | null; lgaId: number | null; cityId: number | null; isStudent: boolean; isTutor: boolean };
  locationText: string;
  emailPrefs: Record<CategoryKey, boolean>;
  pushPrefs: Record<CategoryKey, boolean>;
  push: { publicKey: string; devices: number };
  newsletter: boolean;
  emailConfigured: boolean;
}) {
  return (
    <>
      <Card>
        <CardHeader title="Contact details" />
        <ActionForm action={updateContactAction} className="space-y-4 px-5 pb-5" submitLabel="Save changes" successMessage="Saved.">
          <Field label="Display name" name="displayName" required>
            <Input id="displayName" name="displayName" defaultValue={user.displayName ?? ""} maxLength={60} required />
            <FieldError name="displayName" />
          </Field>
          <Field label="Phone number" name="phone" required>
            <Input id="phone" name="phone" type="tel" defaultValue={user.phone ?? ""} required />
            <FieldError name="phone" />
          </Field>
        </ActionForm>
      </Card>
      <Card>
        <CardHeader title="Location" description={locationText ? `Currently: ${locationText}` : "Not set"} />
        <ActionForm action={setLocationAction} className="px-5 pb-5" submitLabel="Update location" successMessage="Location updated.">
          <LocationPicker states={states} initial={user} />
        </ActionForm>
      </Card>
      <Card id="newsletter">
        <CardHeader title="Newsletter" description="Learning news, events and opportunities by email. Account, booking and payment messages are separate and always arrive." />
        <ActionForm action={newsletterChoiceAction} submitLabel="Save" className="space-y-4 px-5 pb-5">
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-ink-900">
            <input type="checkbox" name="newsletter" defaultChecked={newsletter} className="h-5 w-5 accent-brand-600" />
            Send me the newsletter
          </label>
        </ActionForm>
      </Card>
      <Card id="notifications">
        <CardHeader
          title="Notifications"
          description="Everything always appears in the app. Choose what also comes by email, or as a push on devices you have turned on."
        />
        <ActionForm action={updateEmailPrefsAction} className="space-y-4 px-5 pb-5" submitLabel="Save preferences" successMessage="Preferences saved.">
          <div className="overflow-hidden rounded-[var(--radius-md)] border border-ink-200">
            <div className="grid grid-cols-[1fr_56px_56px] items-center bg-ink-50 px-4 py-2 text-xs font-semibold text-ink-600" aria-hidden="true">
              <span>Send me</span>
              <span className="text-center">Email</span>
              <span className="text-center">Push</span>
            </div>
            {CATEGORIES.map((c) => (
              <div key={c.key} className="grid grid-cols-[1fr_56px_56px] items-center border-t border-ink-100 px-4 py-3">
                <span className="pr-3">
                  <span className="block text-sm font-medium text-ink-900">{c.label}</span>
                  <span className="mt-0.5 block text-xs text-ink-500">{c.description}</span>
                </span>
                <label className="flex h-11 items-center justify-center">
                  <input type="checkbox" name={c.key} defaultChecked={emailPrefs[c.key]} aria-label={`Email: ${c.label}`} className="h-5 w-5 accent-brand-600" />
                </label>
                <label className="flex h-11 items-center justify-center">
                  <input type="checkbox" name={`push_${c.key}`} defaultChecked={pushPrefs[c.key]} aria-label={`Push: ${c.label}`} className="h-5 w-5 accent-brand-600" />
                </label>
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-500">
            {emailConfigured
              ? "Email delivery is configured on this deployment. Messages are sent a few minutes after the event."
              : "Email delivery is not configured on this deployment yet, so these messages stay in the app only. Your choices are saved and apply as soon as an email provider is set up."}
          </p>
        </ActionForm>
        <div className="border-t border-ink-100 px-5 py-4">
          <PushToggle publicKey={push.publicKey} devices={push.devices} />
        </div>
      </Card>
      {(!user.isStudent || !user.isTutor) && (
        <Card>
          <CardHeader title="Add a role" description={user.isTutor ? "Also want to learn? Add the student role." : "Want to teach? Add the tutor role and complete verification."} />
          <ActionForm action={setRoleAction} className="px-5 pb-5" submitLabel={user.isTutor ? "Add student role" : "Add tutor role"} submitVariant="outline">
            <input type="hidden" name="role" value={user.isTutor ? "student" : "tutor"} />
          </ActionForm>
        </Card>
      )}
      <Card>
        <CardHeader title="Change password" />
        <ActionForm action={changePasswordAction} className="space-y-4 px-5 pb-5" submitLabel="Change password" submitVariant="outline" resetOnSuccess>
          <Field label="Current password" name="current" required>
            <Input id="current" name="current" type="password" autoComplete="current-password" required />
            <FieldError name="current" />
          </Field>
          <Field label="New password" name="password" required>
            <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
            <FieldError name="password" />
          </Field>
        </ActionForm>
      </Card>
      <Card className="border-danger-200">
        <CardHeader title="Delete account" description="Personal details are removed; booking and payment records are kept for legal and accounting reasons (NDPA retention)." />
        <ActionForm action={deleteAccountAction} className="space-y-4 px-5 pb-5" submitLabel="Delete my account" submitVariant="danger">
          <Field label="Confirm with your password" name="password" required>
            <Input id="delete-password" name="password" type="password" autoComplete="current-password" required />
          </Field>
        </ActionForm>
      </Card>
    </>
  );
}
