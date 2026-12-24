"use client";

import Link from "next/link";
import { ActionForm, FieldError, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import { changePasswordAction } from "@/server/auth-actions";
import { endDeviceAction, endOtherDevicesAction } from "@/server/settings-actions";

export function PasswordForm() {
  return (
    <ActionForm action={changePasswordAction} className="space-y-4 px-5 pb-5" submitLabel="Change password" resetOnSuccess>
      <Field label="Current password" name="current" required>
        <Input id="current" name="current" type="password" autoComplete="current-password" required />
        <FieldError name="current" />
      </Field>
      <Field label="New password" name="password" required help="At least 8 characters, with letters and a number.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
        <FieldError name="password" />
      </Field>
      <p className="text-sm text-ink-600">
        Forgot the current one?{" "}
        <Link href="/forgot-password" className="font-semibold text-brand-600 hover:underline">
          Get a reset link by email
        </Link>
      </p>
    </ActionForm>
  );
}

export function EndDevice({ id, name }: { id: string; name: string }) {
  return (
    <ActionForm action={endDeviceAction} hideSubmit>
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="outline" size="sm">
        Sign out<span className="sr-only"> {name}</span>
      </SubmitButton>
    </ActionForm>
  );
}

export function EndOtherDevices() {
  return (
    <ActionForm action={endOtherDevicesAction} hideSubmit className="mt-3">
      <SubmitButton variant="outline">Sign out all other devices</SubmitButton>
    </ActionForm>
  );
}
