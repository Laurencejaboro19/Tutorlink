/** What may be uploaded as a learning material. Shared by the upload form and the server. */
const MB = 1024 * 1024;
export const DOC_MAX = 60 * MB;
export const MEDIA_MAX = 500 * MB;
export const PREVIEW_MAX = 20 * MB;
export const WEB_MAX = 25 * MB;

export const FILE_TYPES: Record<string, { label: string; ext: string; group: "doc" | "media" | "image" | "web" }> = {
  "application/pdf": { label: "PDF", ext: "pdf", group: "doc" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { label: "Word", ext: "docx", group: "doc" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { label: "PowerPoint", ext: "pptx", group: "doc" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { label: "Excel", ext: "xlsx", group: "doc" },
  "application/epub+zip": { label: "E-book (EPUB)", ext: "epub", group: "doc" },
  "application/zip": { label: "Interactive package", ext: "zip", group: "web" },
  "video/mp4": { label: "Video (MP4)", ext: "mp4", group: "media" },
  "video/webm": { label: "Video (WebM)", ext: "webm", group: "media" },
  "audio/mpeg": { label: "Audio (MP3)", ext: "mp3", group: "media" },
  "image/png": { label: "Picture", ext: "png", group: "image" },
  "image/jpeg": { label: "Picture", ext: "jpg", group: "image" },
};
export type FileKind = "main" | "preview" | "rights";

export const typesFor = (kind: FileKind) => Object.entries(FILE_TYPES).filter(([, t]) => kind === "main" || ["pdf", "png", "jpg"].includes(t.ext) || (kind === "preview" && t.group === "media")).map(([type]) => type);
export const maxFor = (kind: FileKind, type: string) => (kind === "main" ? (FILE_TYPES[type]?.group === "media" ? MEDIA_MAX : FILE_TYPES[type]?.group === "web" ? WEB_MAX : DOC_MAX) : PREVIEW_MAX);
export const sizeLabel = (b: number) => (b >= MB ? `${(b / MB).toFixed(b >= 10 * MB ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const typeLabel = (type: string) => FILE_TYPES[type]?.label ?? "File";

export function uploadProblem(kind: FileKind, type: string, size: number): string | null {
  if (!typesFor(kind).includes(type)) return kind === "main" ? "Use a PDF, Word, PowerPoint, Excel, EPUB, MP4, WebM, MP3, PNG or JPG file, or a ZIP with an index.html in it." : "Use a PDF, PNG or JPG file.";
  const max = maxFor(kind, type);
  if (!(size > 0) || size > max) return `The file must be smaller than ${sizeLabel(max)}.`;
  return null;
}
