"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { redeemRewardAction } from "@/server/engagement-actions";

/** The key is made once per form, so tapping twice redeems once. */
export function RedeemForm({ itemId, name, cost }: { itemId: string; name: string; cost: string }) {
  const [key] = useState(() => crypto.randomUUID());
  return (
    <ActionForm action={redeemRewardAction} submitLabel={`Use ${cost} credits`} submitVariant="secondary">
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="key" value={key} suppressHydrationWarning />
      <span className="sr-only">Redeem {name}</span>
    </ActionForm>
  );
}
