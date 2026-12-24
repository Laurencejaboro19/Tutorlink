"use client";

import { ActionForm } from "@/components/action-form";
import { Checkbox } from "@/components/ui";
import type { Privacy } from "@/lib/privacy";
import { savePrivacyAction } from "@/server/settings-actions";

export function PrivacyForm({ v, isTutor, isStudent }: { v: Privacy; isTutor: boolean; isStudent: boolean }) {
  return (
    <ActionForm action={savePrivacyAction} className="space-y-5 px-5 pb-5" submitLabel="Save privacy">
      <fieldset>
        <legend className="tl-label">Who can see my profile photo</legend>
        <div className="space-y-1 text-sm text-ink-700">
          {(
            [
              ["everyone", isTutor ? "Everyone, including on my public page" : "Everyone"],
              ["contacts", "Only people I have a session or a chat with"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex min-h-9 items-center gap-3">
              <input type="radio" name="photo" value={value} defaultChecked={v.photo === value} className="h-5 w-5 shrink-0 accent-brand-600" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {isTutor && <Checkbox name="searchEngines" defaultChecked={v.searchEngines} label="Let Google and other search engines show my tutor page" />}
      {isStudent && <Checkbox name="shareLearning" defaultChecked={v.shareLearning} label="Show my level, school and goals to tutors I have a confirmed session with. Details of children are never shown." />}
    </ActionForm>
  );
}
