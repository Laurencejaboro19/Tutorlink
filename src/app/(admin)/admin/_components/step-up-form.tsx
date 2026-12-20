"use client";

import { ActionForm, FieldError } from "@/components/action-form";
import { Input } from "@/components/ui";
import { verifyTwoStepAction } from "@/server/security-actions";

export function StepUpForm({ returnTo }: { returnTo: string }) {
  return (
    <ActionForm action={verifyTwoStepAction} submitLabel="Confirm" className="flex flex-col gap-2 sm:flex-row sm:items-start [&>div:last-child]:mt-0">
      <input type="hidden" name="next" value={returnTo} />
      <div className="sm:w-48">
        <label htmlFor="stepup-code" className="sr-only">Two-step code</label>
        <Input id="stepup-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={9} placeholder="123456" required />
        <FieldError name="code" />
      </div>
    </ActionForm>
  );
}
