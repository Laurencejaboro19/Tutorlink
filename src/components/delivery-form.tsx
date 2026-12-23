"use client";

import { ActionForm } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import { deliveryTermsAction } from "@/server/product-actions";

/** Copies in hand, the delivery cost and how it is sent. Used by sellers and by the publishing team. */
export function DeliveryForm({ id, stock, fee, note, disabled }: { id: string; stock: number | null; fee: string; note: string; disabled: boolean }) {
  return (
    <ActionForm action={deliveryTermsAction} submitLabel="Save delivery" submitVariant="outline" hideSubmit={disabled} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="was" value={stock ?? ""} />
      <fieldset disabled={disabled} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Copies ready to send" name="stock" help="Each order takes copies off this number." required><Input id="stock" name="stock" type="number" min={0} max={100000} defaultValue={stock ?? ""} /></Field>
          <Field label="Delivery cost in naira" name="deliveryFeeNgn" help="For one order, however many copies. You get all of it. Enter 0 if it is free."><Input id="deliveryFeeNgn" name="deliveryFeeNgn" inputMode="decimal" defaultValue={String(Number(fee))} /></Field>
        </div>
        <Field label="How you send it" name="deliveryNote" help="Where you send to and how long it takes. Buyers see this." required><Input id="deliveryNote" name="deliveryNote" maxLength={200} defaultValue={note} placeholder="By GIG to all states, 2 to 5 days" /></Field>
      </fieldset>
    </ActionForm>
  );
}
