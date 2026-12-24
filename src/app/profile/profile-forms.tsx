"use client";

import { useState } from "react";
import { ActionForm, FieldError, useFormResult } from "@/components/action-form";
import { LocationPicker } from "@/components/location-picker";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { Visibility } from "@/components/visibility";
import { updatePhoneAction } from "@/server/account-actions";
import { setLocationAction } from "@/server/onboarding-actions";
import { askIdentityChangeAction, cancelEmailChangeAction, cancelIdentityChangeAction, savePersonalAction, startEmailChangeAction } from "@/server/profile-actions";

type Personal = { fullName: string; displayName: string; dateOfBirth: string };

function BirthField({ v }: { v: Personal }) {
  return (
    <Field label="Date of birth" name="dateOfBirth" help="Used to confirm you are 18 or older.">
      <Input id="dateOfBirth" name="dateOfBirth" type="date" defaultValue={v.dateOfBirth} autoComplete="bday" />
      <FieldError name="dateOfBirth" />
    </Field>
  );
}

function NameFields({ v }: { v: Personal }) {
  return (
    <>
      <Field label="Full name" name="fullName" required help="As it appears on your ID.">
        <Input id="fullName" name="fullName" defaultValue={v.fullName} maxLength={120} autoComplete="name" required />
        <FieldError name="fullName" />
      </Field>
      <BirthField v={v} />
    </>
  );
}

/** Once our team has checked who someone is, the two identity details are corrected by request only. */
export function PersonalForm({ v, locked, waiting }: { v: Personal; locked: boolean; waiting: { fullName?: string | null; dateOfBirth?: string | null } | null }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="space-y-5">
      <ActionForm action={savePersonalAction} submitLabel="Save personal details" className="space-y-4">
        <Field label="Display name" name="displayName" required help="What other people see on bookings, reviews and the leaderboard.">
          <Input id="displayName" name="displayName" defaultValue={v.displayName} maxLength={60} required />
          <FieldError name="displayName" />
        </Field>
        <p className="flex flex-wrap gap-2 text-xs text-ink-500">
          <Visibility kind="public" label="Display name: public" />
          <Visibility kind="private" label="Full name and date of birth: private" />
        </p>
        {locked ? (
          <>
            <input type="hidden" name="fullName" value={v.fullName} />
            {v.dateOfBirth ? <input type="hidden" name="dateOfBirth" value={v.dateOfBirth} /> : !asking && <BirthField v={v} />}
            <dl className="grid gap-3 rounded-[var(--radius-md)] bg-ink-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-ink-500">Full name</dt>
                <dd className="font-medium text-ink-900">{v.fullName}</dd>
              </div>
              {v.dateOfBirth && (
                <div>
                  <dt className="text-ink-500">Date of birth</dt>
                  <dd className="font-medium text-ink-900">{v.dateOfBirth}</dd>
                </div>
              )}
              <p className="text-ink-600 sm:col-span-2">Our team has checked your identity, so {v.dateOfBirth ? "these two change" : "this changes"} only after a review. Your verification stays as it is while you wait.</p>
            </dl>
          </>
        ) : (
          <NameFields v={v} />
        )}
      </ActionForm>
      {locked &&
        (waiting ? (
          <Alert tone="info" title="A correction is waiting for our team">
            {[waiting.fullName && `Name: ${waiting.fullName}`, waiting.dateOfBirth && `Date of birth: ${waiting.dateOfBirth}`].filter(Boolean).join(". ")}
            <ActionForm action={cancelIdentityChangeAction} submitLabel="Cancel this request" submitVariant="outline" className="mt-1">
              <span className="sr-only">Cancel the correction you asked for</span>
            </ActionForm>
          </Alert>
        ) : asking ? (
          <ActionForm action={askIdentityChangeAction} submitLabel="Send to our team" className="space-y-4 rounded-[var(--radius-md)] border border-ink-200 p-4" onSuccess={() => setAsking(false)}>
            <NameFields v={v} />
            <Field label="Why does this need to change?" name="reason" required help="For example a spelling mistake, or a new name after marriage. Our team may ask for a document.">
              <Textarea id="reason" name="reason" maxLength={500} rows={3} required />
              <FieldError name="reason" />
            </Field>
          </ActionForm>
        ) : (
          <Button type="button" variant="outline" onClick={() => setAsking(true)}>
            Ask for a correction
          </Button>
        ))}
    </div>
  );
}

function DebugLink() {
  const { state } = useFormResult();
  const link = state?.ok ? (state.data as { debugLink?: string } | undefined)?.debugLink : undefined;
  return link ? (
    <p className="text-sm">
      Test link: <a className="break-all underline" href={link}>{link}</a>
    </p>
  ) : null;
}

export function EmailForm({ email, confirmed, pending }: { email: string; confirmed: boolean; pending: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="tl-label mb-0">Email address</p>
          <p className="break-all text-ink-900">{email}</p>
          <p className="text-xs text-ink-500">{confirmed ? "Confirmed" : "Not confirmed yet"}. You sign in with this address.</p>
        </div>
        {!open && !pending && (
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
            Change email
          </Button>
        )}
      </div>
      {pending && (
        <Alert tone="info" className="mt-3" title={`Waiting for you to open the link we sent to ${pending}`}>
          Until then you keep signing in with {email}.
          <ActionForm action={cancelEmailChangeAction} submitLabel="Cancel this change" submitVariant="outline" className="mt-1">
            <span className="sr-only">Keep your present email address</span>
          </ActionForm>
        </Alert>
      )}
      {(open || pending) && (
        <ActionForm action={startEmailChangeAction} submitLabel={pending ? "Send a new link" : "Send the link"} className="mt-4 space-y-4 rounded-[var(--radius-md)] border border-ink-200 p-4">
          <DebugLink />
          <Field label="New email address" name="email" required>
            <Input id="email" name="email" type="email" inputMode="email" autoComplete="email" defaultValue={pending ?? ""} required />
            <FieldError name="email" />
          </Field>
          <Field label="Your password" name="password" required help="To make sure it is you.">
            <Input id="password" name="password" type="password" autoComplete="current-password" required />
            <FieldError name="password" />
          </Field>
        </ActionForm>
      )}
    </div>
  );
}

export function PhoneForm({ phone, confirmed }: { phone: string | null; confirmed: boolean }) {
  return (
    <ActionForm action={updatePhoneAction} submitLabel="Save phone number">
      <Field label="Phone number" name="phone" required help={confirmed ? "Confirmed. A new number has to be confirmed again." : "A Nigerian number, like 0803 123 4567."}>
        <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={phone ?? ""} required />
        <FieldError name="phone" />
      </Field>
    </ActionForm>
  );
}

export function LocationForm({ states, initial }: { states: { id: number; name: string }[]; initial: { stateId: number | null; lgaId: number | null; cityId: number | null } }) {
  return (
    <ActionForm action={setLocationAction} submitLabel="Save location" successMessage="Location saved.">
      <LocationPicker states={states} initial={initial} />
    </ActionForm>
  );
}
