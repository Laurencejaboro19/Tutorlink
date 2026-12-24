"use client";

import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input } from "@/components/ui";
import { setRoleAction } from "@/server/onboarding-actions";
import { copyDataAction, deleteAccountAction, pauseAccountAction } from "@/server/settings-actions";

function Password({ id }: { id: string }) {
  return (
    <div>
      <label htmlFor={id} className="tl-label">
        Your password
      </label>
      <Input id={id} name="password" type="password" autoComplete="current-password" required />
      <FieldError name="password" />
    </div>
  );
}

export function AddRole({ role }: { role: "student" | "tutor" }) {
  return (
    <ActionForm action={setRoleAction} submitLabel={role === "tutor" ? "Add teaching" : "Add learning"} submitVariant="outline">
      <input type="hidden" name="role" value={role} />
    </ActionForm>
  );
}

function save(data: unknown) {
  const copy = (data as { copy?: string } | undefined)?.copy;
  if (!copy) return;
  const url = URL.createObjectURL(new Blob([copy], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `tutorlink-my-data-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function DataForm() {
  return (
    <ActionForm action={copyDataAction} onSuccess={save} submitLabel="Download my data" submitVariant="outline" className="px-5 pb-5" resetOnSuccess>
      <Password id="data-password" />
    </ActionForm>
  );
}

export function PauseForm() {
  return (
    <ActionForm action={pauseAccountAction} submitLabel="Pause and sign out" submitVariant="outline">
      <Password id="pause-password" />
    </ActionForm>
  );
}

export function CloseForm() {
  return (
    <ActionForm action={deleteAccountAction} submitLabel="Delete my account" submitVariant="danger" className="space-y-4">
      <Field label="Type DELETE to confirm" name="confirm">
        <Input id="confirm" name="confirm" autoComplete="off" autoCapitalize="characters" required />
        <FieldError name="confirm" />
      </Field>
      <Password id="close-password" />
      <div>
        <Checkbox name="understood" label="I have read what I will lose." />
        <FieldError name="understood" />
      </div>
    </ActionForm>
  );
}
