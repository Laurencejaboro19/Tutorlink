"use client";

import { ActionForm, FieldError, SubmitButton } from "@/components/action-form";
import { Avatar, Field } from "@/components/ui";
import { IMAGE_ACCEPT, IMAGE_UPLOAD_HELP, MAX_PROFILE_PHOTOS } from "@/lib/document-types";
import { removeAvatarAction, uploadAvatarAction } from "@/server/account-actions";
import { addProfilePhotoAction, removeProfilePhotoAction } from "@/server/tutor-profile-actions";

/** One labelled, 44px-tall image input; same rules the server applies. */
function PhotoField({ id, label, help }: { id: string; label: string; help?: string }) {
  return (
    <Field label={label} name={id} help={help ?? IMAGE_UPLOAD_HELP}>
      <input
        id={id}
        name="photo"
        type="file"
        accept={IMAGE_ACCEPT}
        className="block w-full min-h-[44px] cursor-pointer rounded-[var(--radius-md)] border border-ink-200 bg-surface px-3 py-2 text-sm text-ink-700 file:mr-3 file:min-h-[32px] file:rounded-[var(--radius-sm)] file:border-0 file:bg-ink-100 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-ink-700"
      />
      <FieldError name="photo" />
    </Field>
  );
}

/** Profile photo: shown wherever the user's name and avatar appear. */
export function AvatarForms({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
      <Avatar name={name} src={avatarUrl} size={96} className="shrink-0" />
      <div className="min-w-0 flex-1 space-y-3">
        <ActionForm action={uploadAvatarAction} hideSubmit resetOnSuccess>
          <PhotoField id="avatar-photo" label={avatarUrl ? "Change your photo" : "Upload a photo"} help={`A clear photo of your face works best. ${IMAGE_UPLOAD_HELP}`} />
          <div className="mt-3">
            <SubmitButton variant="primary" size="md">
              {avatarUrl ? "Replace photo" : "Upload photo"}
            </SubmitButton>
          </div>
        </ActionForm>
        {avatarUrl && (
          <ActionForm action={removeAvatarAction} submitLabel="Remove photo" submitVariant="outline">
            <span className="sr-only">Remove your profile photo</span>
          </ActionForm>
        )}
      </div>
    </div>
  );
}

/** Up to MAX_PROFILE_PHOTOS photos shown in the About section of a tutor's public profile. */
export function AboutPhotoForms({ photos }: { photos: { id: string; url: string }[] }) {
  const left = MAX_PROFILE_PHOTOS - photos.length;
  return (
    <div className="space-y-4">
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((p, i) => (
            <li key={p.id} className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`Your About photo ${i + 1}`} className="aspect-square w-full rounded-[var(--radius-md)] border border-ink-100 object-cover" />
              <ActionForm action={removeProfilePhotoAction} hideSubmit>
                <input type="hidden" name="id" value={p.id} />
                <SubmitButton variant="outline" size="md" className="w-full">
                  Remove
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
      {left > 0 ? (
        <ActionForm action={addProfilePhotoAction} hideSubmit resetOnSuccess className="rounded-[var(--radius-md)] bg-ink-50 p-3">
          <PhotoField
            id="about-photo"
            label="Add a photo"
            help={`For example you teaching, your classroom or certificates on the wall. Do not upload ID cards. ${IMAGE_UPLOAD_HELP} ${left} of ${MAX_PROFILE_PHOTOS} left.`}
          />
          <div className="mt-3">
            <SubmitButton variant="outline" size="md">
              Add photo
            </SubmitButton>
          </div>
        </ActionForm>
      ) : (
        <p className="text-sm text-ink-500">You have added {MAX_PROFILE_PHOTOS} photos, the most allowed. Remove one to add another.</p>
      )}
    </div>
  );
}
