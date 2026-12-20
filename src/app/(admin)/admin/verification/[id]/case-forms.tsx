"use client";

import { useState } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { decideVerificationAction, revealDocumentNumberAction } from "@/server/verification-actions";

export function DecisionForm({ id, canSuspendOnly }: { id: string; canSuspendOnly: boolean }) {
  return (
    <ActionForm action={decideVerificationAction} submitLabel="Save decision" className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <Field label="Decision" name="decision" required>
        <Select id="decision" name="decision" defaultValue={canSuspendOnly ? "suspended" : "verified"}>
          {!canSuspendOnly && (
            <>
              <option value="verified">Approve: verified</option>
              <option value="needs_info">Ask for more information</option>
              <option value="rejected">Reject</option>
            </>
          )}
          <option value="suspended">Suspend</option>
        </Select>
      </Field>
      <Field label="Note to the person" name="note" help="Required unless approving. Say exactly what to fix or resubmit. They see this.">
        <Textarea id="note" name="note" maxLength={1000} rows={3} />
        <FieldError name="note" />
      </Field>
    </ActionForm>
  );
}

export function RevealNumber({ id, last4 }: { id: string; last4: string | null }) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (value) return <span className="font-mono">{value}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="font-mono">•••• {last4 ?? "????"}</span>
      <Button
        size="sm"
        variant="outline"
        type="button"
        onClick={async () => {
          const r = await revealDocumentNumberAction(id);
          if (r.ok && r.data) setValue(r.data.number);
          else setError(r.ok ? "Not available" : r.error);
        }}
      >
        Show full number (logged)
      </Button>
      {error && <span className="text-xs text-danger-600">{error}</span>}
    </span>
  );
}
