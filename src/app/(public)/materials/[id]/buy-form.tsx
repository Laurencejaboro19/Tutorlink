"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { formatNgn } from "@/lib/money";
import { quoteOrder } from "@/lib/product-quote";
import { buyAction } from "@/server/product-actions";

type Printed = { feeNgn: string; max: number; states: string[]; name: string; phone: string; original: boolean };
export function BuyForm({ productId, priceNgn, balance, pct, printed, refundDays }: { productId: string; priceNgn: string; balance: string; pct: number; printed: Printed | null; refundDays: number }) {
  const [use, setUse] = useState(false);
  const [copies, setCopies] = useState(1);
  const q = quoteOrder({ priceNgn, quantity: copies, deliveryFeeNgn: printed?.feeNgn, balance, pct });
  const free = Number(q.gross) === 0;
  const hasCredit = Number(q.credit) > 0;
  return (
    <ActionForm action={buyAction} submitLabel={free ? "Add to My Library" : `Pay ${formatNgn(use && hasCredit ? q.due : q.gross)}`} className="mt-4 space-y-3">
      <input type="hidden" name="productId" value={productId} />
      {printed && (
        <div className="space-y-3 border-b border-ink-100 pb-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Copies" name="quantity"><Select id="quantity" name="quantity" value={copies} onChange={(e) => setCopies(Number(e.target.value))}>{Array.from({ length: printed.max }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</Select></Field>
            <Field label="State" name="state" required><Select id="state" name="state" defaultValue=""><option value="">Choose one</option>{printed.states.map((s) => <option key={s}>{s}</option>)}</Select></Field>
            <Field label="Who will receive it?" name="name" required><Input id="name" name="name" maxLength={120} defaultValue={printed.name} autoComplete="name" /></Field>
            <Field label="Phone for the courier" name="phone" required><Input id="phone" name="phone" type="tel" maxLength={20} defaultValue={printed.phone} autoComplete="tel" placeholder="08012345678" /></Field>
          </div>
          <Field label="Address" name="address" required><Textarea id="address" name="address" maxLength={300} autoComplete="street-address" placeholder="Number, street, area and town" className="!min-h-[70px]" /></Field>
          <Field label="Note for the courier" name="note"><Input id="note" name="note" maxLength={200} placeholder="Near the central mosque" /></Field>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-ink-600">{copies} {copies === 1 ? "copy" : "copies"}</dt><dd>{formatNgn(q.items)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-600">Delivery</dt><dd>{Number(q.delivery) ? formatNgn(q.delivery) : "Free"}</dd></div>
            <div className="flex justify-between font-semibold text-ink-900"><dt>Total</dt><dd>{formatNgn(q.gross)}</dd></div>
          </dl>
          <p className="text-xs text-ink-500">{printed.original ? "We use" : "The seller sees"} your name, phone and address only to send this order. They are erased 90 days after it arrives.</p>
        </div>
      )}
      {hasCredit && <Checkbox name="useCredits" checked={use} onChange={(e) => setUse(e.target.checked)} label={`Use my credits: ${formatNgn(q.credit)} off (you have ${Number(balance).toLocaleString("en-NG")})`} />}
      <Checkbox name="terms" label={<>{printed ? "" : "For my own learning only. "}I will not {printed ? "copy it for sale" : "share or resell it"}, and I accept the <Link href="/terms" className="underline">terms</Link>.</>} />
      {!free && <p className="text-xs text-ink-500">You pay on Flutterwave&apos;s secure page. If something is wrong with it, tell us within {refundDays} days{printed ? " of it arriving" : ""}.</p>}
    </ActionForm>
  );
}
