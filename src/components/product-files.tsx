"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { ActionForm } from "@/components/action-form";
import { buttonClass, Spinner } from "@/components/ui";
import { FILE_TYPES, sizeLabel, typeLabel, typesFor, uploadProblem, type FileKind } from "@/lib/product-files";
import { attachUploadAction, coverAction, removeFileAction } from "@/server/product-actions";

export type FileRow = { id: string; kind: FileKind; title: string; contentType: string; sizeBytes: number; pages: number | null; warnings: string[]; isNew: boolean; scan?: string | null };

const typeOf = (f: File) => {
  if (FILE_TYPES[f.type]) return f.type;
  const ext = f.name.split(".").pop()?.toLowerCase();
  return Object.entries(FILE_TYPES).find(([, t]) => t.ext === (ext === "jpeg" ? "jpg" : ext))?.[0] ?? f.type;
};

/** Uploads go from the browser straight to private storage, so a slow phone never has to send a big file twice. */
export function ProductFiles({ productId, kind, files, editable, direct, title, help }: { productId: string; kind: FileKind; files: FileRow[]; editable: boolean; direct: boolean; title: string; help: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ name: string; pct: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(file: File) {
    const type = typeOf(file);
    const problem = uploadProblem(kind, type, file.size);
    if (problem) return setError(problem);
    setError(null);
    setBusy({ name: file.name, pct: 0 });
    try {
      const name = file.name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(-80);
      let stored: { pathname: string; url: string | null };
      if (direct) {
        const r = await upload(`products/${productId}/${name}`, file, { access: "private", handleUploadUrl: "/api/products/upload", contentType: type, multipart: file.size > 8 * 1024 * 1024, clientPayload: JSON.stringify({ productId, kind, type, size: file.size }), onUploadProgress: (p) => setBusy({ name: file.name, pct: Math.round(p.percentage) }) });
        stored = { pathname: r.pathname, url: r.url };
      } else {
        const res = await fetch(`/api/products/upload?${new URLSearchParams({ productId, kind, type, name })}`, { method: "POST", body: file });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        stored = d;
      }
      setBusy({ name: file.name, pct: 100 });
      const r = await attachUploadAction({ productId, kind, title: file.name.replace(/\.[^.]+$/, ""), type, ...stored });
      if (!r.ok) setError(r.error);
      else router.refresh();
    } catch (e) {
      setError(e instanceof Error && e.message && !e.message.startsWith("Vercel Blob") ? e.message : "The upload stopped. Check your connection and try again.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section>
      <h3 className="font-semibold text-ink-900">{title}</h3>
      <p className="tl-help">{help}</p>
      <ul className="mt-2 divide-y divide-ink-100">
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
            <div className="min-w-0 flex-1 basis-52">
              <a href={f.contentType === "application/zip" ? `/play/review/${f.id}` : `/api/products/files/${f.id}`} target="_blank" rel="noreferrer" className="break-words font-medium text-brand-600 hover:underline">{f.title}</a>
              <p className="text-xs text-ink-500">{typeLabel(f.contentType)}{f.pages ? `, ${f.pages} pages` : ""} · {sizeLabel(f.sizeBytes)}{f.isNew ? " · not yet approved" : ""}{f.scan ? ` · ${f.scan}` : ""}</p>
              {f.warnings.map((w) => <p key={w} className="text-xs text-warning-600">{w}</p>)}
            </div>
            {editable && (
              <ActionForm action={removeFileAction} submitLabel="Remove" submitVariant="outline">
                <input type="hidden" name="productId" value={productId} />
                <input type="hidden" name="fileId" value={f.id} />
                <input type="hidden" name="kind" value={kind} />
              </ActionForm>
            )}
          </li>
        ))}
        {!files.length && <li className="py-3 text-sm text-ink-500">Nothing uploaded yet.</li>}
      </ul>
      {editable && (
        <div className="mt-2">
          <label className={buttonClass("outline", "sm", busy ? "pointer-events-none opacity-60" : "cursor-pointer")}>
            {busy ? <><Spinner className="mr-2 h-4 w-4" />{busy.pct < 100 ? `Uploading ${busy.pct}%` : "Checking the file"}</> : "Upload a file"}
            <input ref={input} type="file" className="sr-only" disabled={!!busy} accept={typesFor(kind).flatMap((t) => [t, `.${FILE_TYPES[t].ext}`]).join(",")} onChange={(e) => e.target.files?.[0] && void send(e.target.files[0])} />
          </label>
          {busy && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={busy.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${busy.name}`}><div className="h-full bg-brand-600 transition-[width]" style={{ width: `${busy.pct}%` }} /></div>}
          {error && <p className="tl-error" role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}

export function CoverForm({ productId, has }: { productId: string; has: boolean }) {
  return (
    <ActionForm action={coverAction} submitLabel={has ? "Change cover" : "Add cover"} submitVariant="outline" className="space-y-2" resetOnSuccess>
      <input type="hidden" name="productId" value={productId} />
      <input type="file" name="file" accept="image/png,image/jpeg,image/webp" aria-label="Cover picture" className="tl-input text-sm" />
    </ActionForm>
  );
}
