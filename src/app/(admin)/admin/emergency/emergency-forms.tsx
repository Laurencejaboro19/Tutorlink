"use client";

import { Checkbox, Field, Input, Textarea } from "@/components/ui";
import { disabledFeaturesAction, emergencySwitchAction, lockdownAction } from "@/server/admin-console-actions";
import { AdminForm, FieldError } from "../_components/forms";

export function EmergencySwitch({ settingKey, on }: { settingKey: string; on: boolean }) {
  return (
    <AdminForm action={emergencySwitchAction} hidden={{ key: settingKey, value: on ? "off" : "on" }} submitLabel={on ? "Switch off" : "Switch on"} variant={on ? "secondary" : "danger"} stepUp confirm="I understand this affects every user immediately.">
      <Field label="Reason" name="reason" required>
        <Input id={`reason-${settingKey}`} name="reason" maxLength={2000} required />
        <FieldError name="reason" />
      </Field>
    </AdminForm>
  );
}

export function FeaturesForm({ features, disabled, maintenanceMessage }: { features: string[]; disabled: string[]; maintenanceMessage: string }) {
  return (
    <AdminForm action={disabledFeaturesAction} hidden={{}} submitLabel="Save feature switches" variant="outline" stepUp>
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="tl-label">Switched OFF</legend>
        {features.map((f) => (
          <Checkbox key={f} name="features[]" value={f} defaultChecked={disabled.includes(f)} label={f[0].toUpperCase() + f.slice(1)} />
        ))}
      </fieldset>
      <Field label="Maintenance message (optional)" name="maintenanceMessage">
        <Input id="maintenanceMessage" name="maintenanceMessage" maxLength={300} defaultValue={maintenanceMessage} placeholder="We're upgrading payments. Back by 6 PM." />
      </Field>
      <Field label="Reason" name="reason" required>
        <Input id="features-reason" name="reason" maxLength={2000} required />
        <FieldError name="reason" />
      </Field>
    </AdminForm>
  );
}

export function LockdownForm({ active }: { active: boolean }) {
  return (
    <AdminForm action={lockdownAction} hidden={{ mode: active ? "lift" : "lock" }} submitLabel={active ? "Lift lockdown" : "Lock down now"} variant={active ? "secondary" : "danger"} stepUp confirm={active ? "Restore payments, premium, sign-ups and normal service." : "I understand this pauses the platform and signs out every other admin."}>
      <Field label="Reason" name="reason" required>
        <Textarea id="lockdown-reason" name="reason" rows={2} maxLength={2000} required />
        <FieldError name="reason" />
      </Field>
    </AdminForm>
  );
}
