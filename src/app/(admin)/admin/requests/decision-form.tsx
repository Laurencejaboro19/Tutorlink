"use client";

import { ActionForm } from "@/components/action-form";
import { buttonClass, Field, Input } from "@/components/ui";
import { decideIdentityChangeAction } from "@/server/profile-actions";

export function DecisionForm({ id }: { id: string }) {
  return (
    <ActionForm action={decideIdentityChangeAction} hideSubmit className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <Field label="Note to the person" name={`note-${id}`} help="Needed when you decline.">
        <Input id={`note-${id}`} name="note" maxLength={500} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <button name="decision" value="approve" className={buttonClass("primary", "md")}>
          Approve the correction
        </button>
        <button name="decision" value="decline" className={buttonClass("outline", "md")}>
          Decline
        </button>
      </div>
    </ActionForm>
  );
}
