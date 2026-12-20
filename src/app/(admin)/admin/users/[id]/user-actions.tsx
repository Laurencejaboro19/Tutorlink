"use client";

import { Field, Input, Select, Textarea } from "@/components/ui";
import {
  addUserRoleAction,
  adjustCreditAction,
  removeUserAction,
  reverseCreditAction,
  revokeSessionsAction,
  setAdminRoleAction,
  suspendUserAction,
  unsuspendUserAction,
} from "@/server/admin-actions";
import { ADMIN_ROLE_LABELS, ADMIN_ROLES } from "@/lib/permissions";
import { addAdminNoteAction, extendSubscriptionAction, flagUserAction, scheduleEndAction } from "@/server/admin-console-actions";
import { AdminForm, FieldError } from "../../_components/forms";

type Props = { userId: string; status: string; adminRole: string | null; isStudent: boolean; isTutor: boolean; isSelf: boolean; viewerIsSuper: boolean; can: { moderate: boolean; roles: boolean; admins: boolean; sessions: boolean } };

export function ModerationActions({ userId, status, adminRole, isSelf, viewerIsSuper, can }: Props) {
  if (status === "deleted") return <p className="text-sm text-ink-500">This account has been removed. Its bookings, payments and audit history are kept.</p>;
  if (!can.moderate) {
    return can.sessions ? (
      <AdminForm action={revokeSessionsAction} hidden={{ userId }} submitLabel="Sign out of all devices" variant="outline" confirm="I understand all active sessions for this user will be deleted." />
    ) : (
      <p className="text-sm text-ink-500">Suspension, removal and session controls need the moderation permission.</p>
    );
  }
  const protectedAdmin = !!adminRole && !viewerIsSuper;
  return (
    <div className="space-y-6">
      {status === "suspended" ? (
        <AdminForm action={unsuspendUserAction} hidden={{ userId }} submitLabel="Reinstate account" variant="secondary">
          <Field label="Note (optional)" name="note">
            <Input id="note" name="note" maxLength={2000} />
          </Field>
        </AdminForm>
      ) : isSelf ? (
        <p className="text-sm text-ink-500">You cannot suspend your own account.</p>
      ) : (
        <AdminForm action={suspendUserAction} hidden={{ userId }} submitLabel="Suspend account" variant="danger" confirm="I understand this signs the user out everywhere, blocks sign-in and unlists any tutor profile.">
          <Field label="Reason" name="reason" required>
            <Textarea id="reason" name="reason" maxLength={2000} required />
            <FieldError name="reason" />
          </Field>
        </AdminForm>
      )}
      <AdminForm action={revokeSessionsAction} hidden={{ userId }} submitLabel="Sign out of all devices" variant="outline" confirm="I understand all active sessions for this user will be deleted." />
      <div className="border-t border-ink-100 pt-5">
        <h3 className="text-sm font-semibold text-ink-900">Remove user</h3>
        {isSelf ? (
          <p className="mt-1 text-sm text-ink-500">You cannot remove your own account.</p>
        ) : protectedAdmin ? (
          <p className="mt-1 text-sm text-ink-500">Only a super admin can remove another admin.</p>
        ) : (
          <>
            <p className="mb-3 mt-1 text-sm text-ink-500">Clears their name, email, phone and photos, signs them out, blocks sign-in and takes any tutor profile and packages out of search. Bookings, payments and the audit trail are kept. This cannot be undone.</p>
            <AdminForm action={removeUserAction} hidden={{ userId }} submitLabel="Remove user" variant="danger" confirm="I understand this permanently removes the account and cannot be undone.">
              <Field label="Reason" name="reason" required>
                <Textarea id="remove-reason" name="reason" maxLength={2000} required />
                <FieldError name="reason" />
              </Field>
            </AdminForm>
          </>
        )}
      </div>
    </div>
  );
}

export function RoleActions({ userId, adminRole, isStudent, isTutor, isSelf, can }: Props) {
  if (!can.admins && !can.roles) return <p className="text-sm text-ink-500">Only the Super Admin can change admin roles.</p>;
  return (
    <div className="space-y-6">
      {!can.admins ? null : isSelf ? (
        <p className="text-sm text-ink-500">You cannot change your own admin role. Ask another super admin.</p>
      ) : (
        <AdminForm action={setAdminRoleAction} hidden={{ userId }} submitLabel="Update admin role" stepUp confirm="I understand this changes what this person can do across the platform.">
          <Field label="Admin role" name="adminRole" help="Each role has its own permissions (see Admins & permissions). The Super Admin always has every permission.">
            <Select id="adminRole" name="adminRole" defaultValue={adminRole ?? "none"}>
              <option value="none">No admin access</option>
              {ADMIN_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ADMIN_ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
            <FieldError name="adminRole" />
          </Field>
        </AdminForm>
      )}
      {can.roles && (!isStudent || !isTutor) && (
        <AdminForm action={addUserRoleAction} hidden={{ userId }} submitLabel="Add role" variant="outline">
          <Field label="Add platform role" name="role">
            <Select id="role" name="role" defaultValue={!isStudent ? "student" : "tutor"}>
              {!isStudent && <option value="student">Student</option>}
              {!isTutor && <option value="tutor">Tutor (creates an empty tutor profile)</option>}
            </Select>
          </Field>
        </AdminForm>
      )}
    </div>
  );
}

export function CreditActions({ userId, canAdjust }: { userId: string; canAdjust: boolean }) {
  if (!canAdjust) return <p className="text-sm text-ink-500">Credit adjustments are a finance action.</p>;
  return (
    <AdminForm action={adjustCreditAction} hidden={{ userId }} submitLabel="Issue credit" confirm="I understand this adds redeemable credit to the user's balance and is recorded in the audit log.">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (NGN)" name="amountNgn" required>
          <Input id="amountNgn" name="amountNgn" inputMode="decimal" placeholder="500" required />
          <FieldError name="amountNgn" />
        </Field>
        <Field label="Reason" name="reason" required>
          <Input id="reason" name="reason" maxLength={2000} required placeholder="Goodwill for cancelled session" />
          <FieldError name="reason" />
        </Field>
      </div>
    </AdminForm>
  );
}

export function ReverseCreditButton({ entryId }: { entryId: string }) {
  return (
    <details>
      <summary className="cursor-pointer text-xs font-semibold text-danger-600 hover:underline">Reverse</summary>
      <div className="mt-2 w-72 max-w-full">
        <AdminForm action={reverseCreditAction} hidden={{ entryId }} submitLabel="Reverse credit" variant="danger" confirm="I understand this deducts the credit from the user's balance.">
          <Field label="Reason" name="reason" required>
            <Input id={`reason-${entryId}`} name="reason" maxLength={2000} required />
            <FieldError name="reason" />
          </Field>
        </AdminForm>
      </div>
    </details>
  );
}

export function NoteForm({ userId }: { userId: string }) {
  return (
    <AdminForm action={addAdminNoteAction} hidden={{ userId }} submitLabel="Add note" variant="outline">
      <Field label="Internal note" name="body" help="Visible to admins only. Notes cannot be edited or deleted.">
        <Textarea id="note-body" name="body" maxLength={4000} rows={3} required />
        <FieldError name="body" />
      </Field>
    </AdminForm>
  );
}

export function FlagForm({ userId, flagged }: { userId: string; flagged: boolean }) {
  return flagged ? (
    <AdminForm action={flagUserAction} hidden={{ userId, mode: "unflag" }} submitLabel="Clear flag" variant="outline" />
  ) : (
    <AdminForm action={flagUserAction} hidden={{ userId, mode: "flag" }} submitLabel="Flag as suspicious" variant="danger">
      <Field label="Why?" name="reason" required>
        <Input id="flag-reason" name="reason" maxLength={2000} required placeholder="e.g. several accounts from one phone" />
        <FieldError name="reason" />
      </Field>
    </AdminForm>
  );
}

export function SubscriptionRowActions({ subscriptionId, lifetime }: { subscriptionId: string; lifetime: boolean }) {
  return (
    <details>
      <summary className="cursor-pointer text-xs font-semibold text-brand-600 hover:underline">Manage</summary>
      <div className="mt-2 w-72 max-w-full space-y-4">
        {!lifetime && (
          <AdminForm action={extendSubscriptionAction} hidden={{ subscriptionId }} submitLabel="Extend" variant="outline">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Days" name="days">
                <Input id={`days-${subscriptionId}`} name="days" inputMode="numeric" defaultValue="30" />
              </Field>
              <Field label="Reason" name="reason">
                <Input id={`ext-reason-${subscriptionId}`} name="reason" maxLength={2000} />
              </Field>
            </div>
            <FieldError name="reason" />
          </AdminForm>
        )}
        <AdminForm action={scheduleEndAction} hidden={{ subscriptionId }} submitLabel="Schedule end" variant="outline">
          <div className="grid grid-cols-2 gap-2">
            <Field label="End on" name="endsOn">
              <Input id={`end-${subscriptionId}`} name="endsOn" type="date" />
            </Field>
            <Field label="Reason" name="reason">
              <Input id={`end-reason-${subscriptionId}`} name="reason" maxLength={2000} />
            </Field>
          </div>
          <FieldError name="endsOn" />
        </AdminForm>
      </div>
    </details>
  );
}
