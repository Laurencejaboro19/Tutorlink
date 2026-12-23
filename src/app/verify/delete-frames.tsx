"use client";

import { ActionForm } from "@/components/action-form";
import { deleteMyFramesAction } from "@/server/verification-actions";

export function DeleteFramesButton() {
  return <ActionForm action={async () => (await deleteMyFramesAction()) as never} submitLabel="Delete my camera pictures now" submitVariant="outline">{null}</ActionForm>;
}
