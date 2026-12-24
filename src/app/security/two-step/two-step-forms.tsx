"use client";

import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { Alert, Button, ButtonLink, Field, Input } from "@/components/ui";
import { confirmTwoStepSetupAction, disableOwnTwoStepAction, startTwoStepSetupAction, verifyTwoStepAction } from "@/server/security-actions";

export function StartSetup() {
  const router = useRouter();
  const [state, action, pending] = useActionState(async () => {
    const r = await startTwoStepSetupAction();
    if (r?.ok) router.refresh();
    return r;
  }, null);
  return (
    <form action={action}>
      {state && !state.ok && <Alert tone="danger" className="mb-3">{state.error}</Alert>}
      <Button type="submit" loading={pending}>Start setup</Button>
    </form>
  );
}

export function SetupTwoStep({ next }: { next: string }) {
  // Own form state (not ActionForm): ActionForm refreshes the page on success, which would
  // unmount this component before the one-time recovery codes are shown.
  const [state, action, pending] = useActionState(confirmTwoStepSetupAction, null);
  const codes = state?.ok ? (state.data?.recoveryCodes ?? []) : null;
  if (codes) {
    return (
      <div className="space-y-4 animate-pop">
        <Alert tone="success" title="Two-step sign-in is on">
          Save these recovery codes now. Each works once if you lose your phone. They won&apos;t be shown again.
        </Alert>
        <ul className="grid grid-cols-2 gap-2 rounded-[var(--radius-md)] border border-ink-200 bg-ink-50 p-4 font-mono text-sm tracking-wider text-ink-900">
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={codes.join("\n")} label="Copy codes" />
          <ButtonLink href={next} variant="primary">I&apos;ve saved them — continue</ButtonLink>
        </div>
      </div>
    );
  }
  const err = state && !state.ok ? state : null;
  return (
    <form action={action} className="space-y-3" noValidate>
      {err && <Alert tone="danger">{err.error}</Alert>}
      <Field label="6-digit code" name="code" required>
        <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} placeholder="123456" required aria-invalid={err ? true : undefined} />
      </Field>
      <Button type="submit" loading={pending}>Turn on two-step sign-in</Button>
    </form>
  );
}

export function VerifyTwoStep({ next }: { next: string }) {
  return (
    <ActionForm action={verifyTwoStepAction} submitLabel="Verify">
      <input type="hidden" name="next" value={next} />
      <Field label="Code" name="code" required help="6 digits, or a recovery code like ABCD-EF23.">
        <Input id="code" name="code" autoComplete="one-time-code" maxLength={9} placeholder="123456" required autoFocus />
        <FieldError name="code" />
      </Field>
    </ActionForm>
  );
}

export function DisableTwoStep() {
  return (
    <ActionForm action={disableOwnTwoStepAction} submitLabel="Turn off" submitVariant="danger">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Password" name="password" required>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
          <FieldError name="password" />
        </Field>
        <Field label="Current code" name="code" required>
          <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={9} required />
        </Field>
      </div>
    </ActionForm>
  );
}
