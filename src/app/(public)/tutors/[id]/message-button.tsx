"use client";

import { ActionForm } from "@/components/action-form";
import { Select } from "@/components/ui";
import { openConversationAction } from "@/server/chat-actions";

export function MessageTutorButton({ tutorId, learners }: { tutorId: string; learners: { id: string; name: string }[] }) {
  return (
    <ActionForm action={openConversationAction} submitLabel="Message" submitVariant="outline" className="flex flex-col gap-2">
      <input type="hidden" name="tutorId" value={tutorId} />
      {learners.length > 0 && (
        <Select name="learnerId" aria-label="Who is this about?" defaultValue={learners[0].id} className="text-sm">
          {learners.map((l) => (
            <option key={l.id} value={l.id}>
              About {l.name}
            </option>
          ))}
          <option value="">About me</option>
        </Select>
      )}
    </ActionForm>
  );
}
