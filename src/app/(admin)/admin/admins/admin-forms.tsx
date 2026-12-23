"use client";

import { useActionState } from "react";
import { Field, Input, Select, Textarea, cn } from "@/components/ui";
import { ADMIN_ROLE_LABELS, ADMIN_ROLES, type Permission } from "@/lib/permissions";
import { assignAdminAction, cancelInviteAction, resetAdminMfaAction, revokeAdminSessionsAction, setPermissionAction } from "@/server/admin-console-actions";
import { AdminForm, FieldError } from "../_components/forms";

export function AssignAdminForm() {
  return (
    <AdminForm action={assignAdminAction} hidden={{}} submitLabel="Make admin" stepUp confirm="I understand this gives the person admin access.">
      <Field label="Their account email" name="email" required>
        <Input id="admin-email" name="email" type="email" required />
        <FieldError name="email" />
      </Field>
      <Field label="Role" name="role">
        <Select id="admin-role" name="role" defaultValue="support">
          {ADMIN_ROLES.map((r) => (
            <option key={r} value={r}>
              {ADMIN_ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
      </Field>
    </AdminForm>
  );
}

export const CancelInvite = ({ id }: { id: string }) => <AdminForm action={cancelInviteAction} hidden={{ id }} submitLabel="Cancel" variant="secondary" />;

/** Three-way switch: role default / allow / block. Saves on click. */
export function PermissionToggle({ userId, permission, state }: { userId: string; permission: Permission; state: "grant" | "revoke" | "default" }) {
  const [res, action, pending] = useActionState(async (_p: unknown, fd: FormData) => setPermissionAction(null, fd), null);
  const opts: { v: "default" | "grant" | "revoke"; label: string }[] = [
    { v: "default", label: "Role default" },
    { v: "grant", label: "Allow" },
    { v: "revoke", label: "Block" },
  ];
  return (
    <form action={action} className="flex items-center gap-1" aria-label={`Permission: ${permission}`}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="permission" value={permission} />
      {opts.map((o) => (
        <button
          key={o.v}
          name="mode"
          value={o.v}
          type="submit"
          disabled={pending}
          aria-pressed={state === o.v}
          className={cn(
            "min-h-8 rounded-full px-2.5 text-xs font-semibold transition-colors",
            state === o.v ? (o.v === "revoke" ? "bg-danger-100 text-danger-600" : o.v === "grant" ? "bg-success-100 text-success-600" : "bg-ink-100 text-ink-800") : "text-ink-500 hover:bg-ink-50",
          )}
        >
          {o.label}
        </button>
      ))}
      {res && !res.ok && <span className="ml-2 text-xs text-danger-600" role="alert">{res.error}</span>}
    </form>
  );
}

export function AdminSessionActions({ userId, hasMfa }: { userId: string; hasMfa: boolean }) {
  return (
    <details className="border-t border-ink-100 pt-3">
      <summary className="cursor-pointer text-sm font-semibold text-ink-700">Sessions and two-step</summary>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <AdminForm action={revokeAdminSessionsAction} hidden={{ userId }} submitLabel="Sign out everywhere" variant="outline" confirm="Sign this admin out of every device." />
        {hasMfa && (
          <AdminForm action={resetAdminMfaAction} hidden={{ userId }} submitLabel="Reset two-step" variant="danger" stepUp confirm="They lose their current authenticator setup and are signed out.">
            <Field label="Reason" name="reason" required>
              <Textarea id={`mfa-reason-${userId}`} name="reason" rows={2} required />
              <FieldError name="reason" />
            </Field>
          </AdminForm>
        )}
      </div>
    </details>
  );
}
