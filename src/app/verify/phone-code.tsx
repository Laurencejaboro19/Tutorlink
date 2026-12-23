"use client";

import { useCallback, useState } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, CardHeader, Field, Input } from "@/components/ui";
import { confirmPhoneCodeAction, sendPhoneCodeAction } from "@/server/verification-actions";

/** Shown only while a text message service is switched on. */
export function PhoneCode({ phone }: { phone: string }) {
  const [sent, setSent] = useState(false);
  const onSent = useCallback(() => setSent(true), []);
  return (
    <Card className="mb-6">
      <CardHeader title="Confirm your phone number" description={`We text a 6-digit code to ${phone}. You can change the number in your account first.`} />
      <div className="space-y-4 px-5 pb-5">
        <ActionForm action={sendPhoneCodeAction} submitLabel={sent ? "Send a new code" : "Text me a code"} submitVariant={sent ? "outline" : "primary"} onSuccess={onSent}>
          <span />
        </ActionForm>
        {sent && (
          <ActionForm action={confirmPhoneCodeAction} submitLabel="Confirm my number">
            <Field label="Code" name="code" required help="It works for 10 minutes. Nobody from TutorLink-NG will ever ask you for it.">
              <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
            </Field>
            <FieldError name="code" />
          </ActionForm>
        )}
      </div>
    </Card>
  );
}
