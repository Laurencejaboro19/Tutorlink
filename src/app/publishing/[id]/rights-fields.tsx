"use client";

import { useState } from "react";
import { Alert, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";

export function RightsFields({ basis: initial, options, holder, note, transferred, expires, disabled }: { basis: string; options: Record<string, string>; holder: string; note: string; transferred: boolean; expires: string; disabled: boolean }) {
  const [basis, setBasis] = useState(initial);
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <Field label="On what basis may we sell it?" name="basis"><Select id="basis" name="basis" value={basis} onChange={(e) => setBasis(e.target.value)}>{Object.entries(options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      {basis !== "owned" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Who gave us the rights" name="holder"><Input id="holder" name="holder" defaultValue={holder} maxLength={160} /></Field>
          <Field label="Ends on" name="expiresOn" help="Leave empty if it has no end. The work goes off sale after this day."><Input id="expiresOn" name="expiresOn" type="date" defaultValue={expires} /></Field>
        </div>
      )}
      {basis === "commissioned" && (
        <>
          <Alert tone="info">Paying someone to make a work does not make TutorLink-NG its owner. The rights have to be handed over in writing.</Alert>
          <Checkbox name="transferred" defaultChecked={transferred} label="The signed agreement above gives us the rights to publish and sell this work." />
        </>
      )}
      <Field label="Notes on the terms" name="note"><Textarea id="r-note" name="note" defaultValue={note} maxLength={3000} className="!min-h-[80px]" /></Field>
    </fieldset>
  );
}
