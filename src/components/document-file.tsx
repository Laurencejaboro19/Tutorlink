import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import { formatDate } from "@/lib/time";

/** Metadata shape shared by the tutor and admin views. Never carries a storage key or blob URL. */
export type DocumentFile = {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: Date;
};

const TYPE_LABELS: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG image",
  "image/png": "PNG image",
  "image/webp": "WebP image",
};

export function fileTypeLabel(contentType: string) {
  return TYPE_LABELS[contentType] ?? contentType;
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** One uploaded file: name, type, size, upload date and a link to the authorised route. */
export function DocumentRow({ doc, newTab, action, label }: { doc: DocumentFile; newTab?: boolean; action?: ReactNode; label?: string }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-ink-200 p-3">
      {label && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 text-sm">
          <p className="break-all font-medium text-ink-900">{doc.originalName}</p>
          <p className="text-ink-500">
            {fileTypeLabel(doc.contentType)} · {formatFileSize(doc.sizeBytes)} · uploaded {formatDate(doc.createdAt)}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a
            href={`/api/documents/${doc.id}`}
            className={buttonClass("outline", "md")}
            {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {newTab ? "View document" : "View"}
          </a>
          {action}
        </div>
      </div>
    </div>
  );
}

/** Legacy free-text reference from before uploads existed. */
export function DeclaredReference({ text, label = "Declared by tutor (no file uploaded)" }: { text: string; label?: string }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-dashed border-ink-200 p-3 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-1 break-all text-ink-900">{text}</p>
    </div>
  );
}
