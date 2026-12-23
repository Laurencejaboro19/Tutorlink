"use client";

import { useState } from "react";
import { Field, Select, Textarea } from "@/components/ui";
import { accessDecisionAction } from "@/server/verification-actions";
import { AdminForm, FieldError } from "../../../_components/forms";

export function AccessForm({ userId, role, status, ready, canSuspend }: { userId: string; role: string; status: string; ready: boolean; canSuspend: boolean }) {
  const options = [
    ...(status !== "approved" && status !== "suspended" ? [...(ready ? [["approve", "Give final approval"]] : []), ["needs_info", "Ask for more information"], ["rejected", "Do not approve"]] : []),
    ...(canSuspend && status === "suspended" ? [["reinstate", "Lift the suspension"]] : []),
    ...(canSuspend && status !== "suspended" ? [["suspend", "Suspend now"]] : []),
  ];
  const [what, setWhat] = useState(options[0]?.[0] ?? "");
  if (!options.length) return null;
  return (
    <AdminForm action={accessDecisionAction} hidden={{ userId, role }} submitLabel="Save" variant={what === "suspend" ? "danger" : "primary"}>
      <Field label="Decision" name="what">
        <Select id={`what-${role}`} name="what" value={what} onChange={(e) => setWhat(e.target.value)}>
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Note to the person" name="note" help={what === "suspend" ? "They see this. Booked sessions go ahead unless you cancel them." : what === "approve" || what === "reinstate" ? "Optional." : "They see this. Say exactly what to do next."}>
        <Textarea id={`note-${role}`} name="note" rows={2} maxLength={1000} className="!min-h-[60px]" />
        <FieldError name="note" />
      </Field>
    </AdminForm>
  );
}
