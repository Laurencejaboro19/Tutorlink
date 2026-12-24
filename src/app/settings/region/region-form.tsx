"use client";

import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Select } from "@/components/ui";
import { saveRegionAction } from "@/server/settings-actions";

export function RegionForm({ v, zones, dates }: { v: { timezone: string; dateFormat: string; timeFormat: string }; zones: [string, { value: string; label: string }[]][]; dates: [string, string][] }) {
  return (
    <ActionForm action={saveRegionAction} className="space-y-4 px-5 pb-5" submitLabel="Save">
      <Field label="Time zone" name="timezone">
        <Select id="timezone" name="timezone" defaultValue={v.timezone}>
          <option value="Africa/Lagos">Nigeria (Lagos)</option>
          {zones.map(([area, list]) => (
            <optgroup key={area} label={area}>
              {list.map((z) => (
                <option key={z.value} value={z.value}>
                  {z.label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <FieldError name="timezone" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Dates" name="dateFormat">
          <Select id="dateFormat" name="dateFormat" defaultValue={v.dateFormat}>
            {dates.map(([k, example]) => (
              <option key={k} value={k}>
                {example}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Times" name="timeFormat">
          <Select id="timeFormat" name="timeFormat" defaultValue={v.timeFormat}>
            <option value="24">24-hour (17:30)</option>
            <option value="12">12-hour (5:30 pm)</option>
          </Select>
        </Field>
      </div>
    </ActionForm>
  );
}
