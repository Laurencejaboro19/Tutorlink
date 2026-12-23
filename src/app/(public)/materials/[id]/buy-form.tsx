"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Checkbox } from "@/components/ui";
import { buyAction } from "@/server/product-actions";

export function BuyForm({ productId, free, credit, price, refundDays }: { productId: string; free: boolean; credit: { use: string; due: string; balance: string } | null; price: string; refundDays: number }) {
  const [use, setUse] = useState(false);
  return (
    <ActionForm action={buyAction} submitLabel={free ? "Add to My Library" : `Pay ${use && credit ? credit.due : price}`} className="mt-4 space-y-3">
      <input type="hidden" name="productId" value={productId} />
      {credit && <Checkbox name="useCredits" checked={use} onChange={(e) => setUse(e.target.checked)} label={`Use my credits: ${credit.use} off (you have ${credit.balance})`} />}
      <Checkbox name="terms" label={<>For my own learning only. I will not share or resell it, and I accept the <Link href="/terms" className="underline">terms</Link>.</>} />
      {!free && <p className="text-xs text-ink-500">You pay on Flutterwave&apos;s secure page. If something is wrong with it, tell us within {refundDays} days.</p>}
    </ActionForm>
  );
}
