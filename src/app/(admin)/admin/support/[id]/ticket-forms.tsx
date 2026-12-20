"use client";

import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Select, Textarea } from "@/components/ui";
import { staffReplyAction, updateTicketAction } from "@/server/support-actions";

export function StaffReplyForm({ ticketId }: { ticketId: string }) {
  return (
    <ActionForm action={staffReplyAction} submitLabel="Send" resetOnSuccess className="space-y-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <Field label="Reply" name="body">
        <Textarea id="body" name="body" maxLength={4000} rows={4} required />
        <FieldError name="body" />
      </Field>
      <div className="flex flex-wrap items-center gap-4">
        <Checkbox name="internal" value="1" label="Internal note (the user never sees it)" />
        <label className="text-sm text-ink-700">
          Then mark as{" "}
          <select name="setStatus" defaultValue="" className="tl-input ml-1 inline-block w-auto py-1">
            <option value="">Waiting for the user</option>
            <option value="resolved">Resolved</option>
            <option value="open">Still open</option>
          </select>
        </label>
      </div>
    </ActionForm>
  );
}

export function TicketControls({ ticketId, agents, current, canOversee }: { ticketId: string; agents: { id: string; fullName: string }[]; current: { assignedTo: string | null; priority: string; status: string; escalated: boolean }; canOversee: boolean }) {
  return (
    <ActionForm action={updateTicketAction} submitLabel="Update" submitVariant="outline" className="space-y-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <Field label="Assigned to" name="assignTo">
        <Select id="assignTo" name="assignTo" defaultValue={current.assignedTo ?? "none"}>
          <option value="none">Nobody</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.fullName}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Priority" name="priority">
        <Select id="priority" name="priority" defaultValue={current.priority}>
          {["low", "normal", "high", "urgent"].map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Status" name="status">
        <Select id="status" name="status" defaultValue={current.status}>
          <option value="open">Open</option>
          <option value="awaiting_user">Waiting for the user</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </Select>
      </Field>
      <Field label="Escalation" name="escalated">
        <Select id="escalated" name="escalated" defaultValue={current.escalated ? "yes" : ""}>
          <option value="">{current.escalated ? "Keep escalated" : "Not escalated"}</option>
          {!current.escalated && <option value="yes">Escalate to a senior admin</option>}
          {current.escalated && canOversee && <option value="no">De-escalate</option>}
        </Select>
      </Field>
    </ActionForm>
  );
}
