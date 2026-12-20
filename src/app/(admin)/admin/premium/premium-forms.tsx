"use client";

import { useActionState } from "react";
import { CopyButton } from "@/components/copy-button";
import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { createCodesAction, grantPremiumAction, revokeCodeAction } from "@/server/admin-console-actions";
import { AdminForm, FieldError } from "../_components/forms";

function PlanAndDuration({ idPrefix }: { idPrefix: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Plan" name="planCode">
        <Select id={`${idPrefix}-plan`} name="planCode" defaultValue="premium">
          <option value="premium">Premium</option>
          <option value="premium_plus">Premium+</option>
        </Select>
      </Field>
      <Field label="Duration" name="duration">
        <Select id={`${idPrefix}-duration`} name="duration" defaultValue="30">
          <option value="7">7 days</option>
          <option value="14">14 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
          <option value="180">6 months</option>
          <option value="365">1 year</option>
          <option value="lifetime">Lifetime</option>
        </Select>
      </Field>
    </div>
  );
}

export function GrantPremiumForm() {
  return (
    <AdminForm action={grantPremiumAction} hidden={{}} submitLabel="Grant premium" confirm="I understand this gives premium without payment and is recorded under my name.">
      <Field label="Tutor emails" name="emails" required>
        <Textarea id="grant-emails" name="emails" rows={3} required placeholder={"ada@example.com\nchidi@example.com"} />
        <FieldError name="emails" />
      </Field>
      <PlanAndDuration idPrefix="grant" />
      <Field label="Type" name="source">
        <Select id="grant-source" name="source" defaultValue="complimentary">
          <option value="complimentary">Complimentary</option>
          <option value="promotional">Promotional</option>
          <option value="admin_grant">Administrative grant</option>
        </Select>
      </Field>
      <Field label="Reason" name="reason" required>
        <Input id="grant-reason" name="reason" maxLength={2000} required placeholder="Launch partner, December 2026" />
        <FieldError name="reason" />
      </Field>
      <Checkbox name="startNow" label="Start now (don't wait for their current plan to end)" />
    </AdminForm>
  );
}

export function CreateCodesForm() {
  const [state, action, pending] = useActionState(createCodesAction, null);
  const codes = state?.ok ? state.data?.codes : undefined;
  return (
    <div className="space-y-4">
      {codes && codes.length > 0 && (
        <div className="space-y-3 animate-pop">
          <Alert tone="success" title={`${codes.length} code${codes.length === 1 ? "" : "s"} ready`}>Copy them now. Only the last four characters are kept.</Alert>
          <pre className="max-h-48 overflow-auto rounded-[var(--radius-md)] border border-ink-200 bg-ink-50 p-3 font-mono text-sm text-ink-900">{codes.join("\n")}</pre>
          <CopyButton text={codes.join("\n")} label="Copy codes" />
        </div>
      )}
      <form action={action} className="space-y-3" noValidate>
        {state && !state.ok && <Alert tone="danger">{state.error}</Alert>}
        <PlanAndDuration idPrefix="code" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="How many codes" name="count">
            <Input id="code-count" name="count" inputMode="numeric" defaultValue="1" />
          </Field>
          <Field label="Uses per code" name="maxRedemptions">
            <Input id="code-uses" name="maxRedemptions" inputMode="numeric" defaultValue="1" />
          </Field>
          <Field label="Code expires on (optional)" name="expiresOn">
            <Input id="code-expires" name="expiresOn" type="date" />
          </Field>
          <Field label="Label (optional)" name="label">
            <Input id="code-label" name="label" maxLength={120} placeholder="UNIBEN campus drive" />
          </Field>
        </div>
        <Button type="submit" loading={pending}>
          Create codes
        </Button>
      </form>
    </div>
  );
}

export function RevokeCodeButton({ codeId }: { codeId: string }) {
  return <AdminForm action={revokeCodeAction} hidden={{ codeId }} submitLabel="Revoke" variant="outline" className="[&_button]:h-8 [&>div]:mt-0" />;
}
