"use client";

import Link from "next/link";
import { ActionForm, useFormResult } from "@/components/action-form";
import { buttonClass } from "@/components/ui";
import { confirmEmailChangeAction } from "@/server/profile-actions";

function Submit() {
  const { state, pending } = useFormResult();
  if (state?.ok)
    return (
      <Link href="/profile" className={buttonClass("primary", "md", "w-full")}>
        Go to my profile
      </Link>
    );
  return (
    <button className={buttonClass("primary", "md", "w-full")} disabled={pending}>
      Confirm this address
    </button>
  );
}

export function ConfirmEmailForm({ token }: { token: string }) {
  return (
    <ActionForm action={confirmEmailChangeAction} hideSubmit className="mt-6">
      <input type="hidden" name="token" value={token} />
      <Submit />
    </ActionForm>
  );
}
