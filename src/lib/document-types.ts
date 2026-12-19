/**
 * Upload limits shared by the service that enforces them (`src/server/documents.ts`) and
 * the client forms that advertise them. Plain constants only — no server-only import — so
 * a client component can show the same rules the server applies.
 */

export const ALLOWED_DOCUMENT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type AllowedDocumentType = (typeof ALLOWED_DOCUMENT_TYPES)[number];

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
export const MAX_DOCUMENT_LABEL = "8 MB";

/** `accept` attribute for `<input type="file">`: media types plus the matching extensions. */
export const DOCUMENT_ACCEPT = `${ALLOWED_DOCUMENT_TYPES.join(",")},.pdf,.jpg,.jpeg,.png,.webp`;
export const DOCUMENT_TYPES_LABEL = "PDF, JPG, PNG or WebP";
export const DOCUMENT_UPLOAD_HELP = `${DOCUMENT_TYPES_LABEL}, up to ${MAX_DOCUMENT_LABEL}.`;

/* Public profile images (profile photo, About-section photos). Images only, smaller limit. */
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_LABEL = "5 MB";
export const IMAGE_ACCEPT = `${ALLOWED_IMAGE_TYPES.join(",")},.jpg,.jpeg,.png,.webp`;
export const IMAGE_TYPES_LABEL = "JPG, PNG or WebP";
export const IMAGE_UPLOAD_HELP = `${IMAGE_TYPES_LABEL}, up to ${MAX_IMAGE_LABEL}.`;
/** How many photos a tutor can add to the About section of their public profile. */
export const MAX_PROFILE_PHOTOS = 4;
