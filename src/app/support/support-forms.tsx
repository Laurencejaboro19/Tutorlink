"use client";

import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { createTicketAction, userReplyAction } from "@/server/support-actions";

export function NewTicketForm({ categories, topic }: { categories: [string, string][]; topic?: string }) {
  return (
    <ActionForm action={createTicketAction} submitLabel="Send to support" className="space-y-4">
      <Field label="What is it about?" name="category" required>
        <Select id="category" name="category" defaultValue={topic ?? "other"}>
          {categories.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Subject" name="subject" required>
        <Input id="subject" name="subject" maxLength={140} required />
        <FieldError name="subject" />
      </Field>
      <Field label="Tell us what happened" name="body" required help={topic === "technical" ? "Say which page you were on, what you pressed and what happened. Never share your password or card number." : "Include booking or payment references if you have them. Never share your password or card number."}>
        <Textarea id="body" name="body" maxLength={4000} required />
        <FieldError name="body" />
      </Field>
    </ActionForm>
  );
}

export function ReplyForm({ ticketId }: { ticketId: string }) {
  return (
    <ActionForm action={userReplyAction} submitLabel="Send reply" resetOnSuccess className="space-y-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <Field label="Your reply" name="body">
        <Textarea id="body" name="body" maxLength={4000} required rows={3} />
        <FieldError name="body" />
      </Field>
    </ActionForm>
  );
}
