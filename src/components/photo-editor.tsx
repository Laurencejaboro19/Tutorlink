"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { IMAGE_ACCEPT } from "@/lib/document-types";
import { removeAvatarAction, uploadAvatarAction } from "@/server/account-actions";
import { Alert, Avatar, Button, buttonClass } from "./ui";

const VIEW = 264; // the square people see while they move the photo
const OUT = 640; // the square that is saved
const MAX_MB = 25;

type Pic = { url: string; w: number; h: number };
type At = { x: number; y: number; zoom: number };

/**
 * Change, reposition, crop and remove the profile photo. The crop happens on the person's own
 * device, so a large phone photo never has to be uploaded whole. The server checks the result again.
 */
export function PhotoEditor({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [pic, setPic] = useState<Pic | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);

  useEffect(() => () => void (pic && URL.revokeObjectURL(pic.url)), [pic]);

  function choose(f: File | undefined) {
    setMsg(null);
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return setMsg({ tone: "danger", text: "Choose a JPG, PNG or WebP photo." });
    if (f.size > MAX_MB * 1024 * 1024) return setMsg({ tone: "danger", text: `That photo is larger than ${MAX_MB} MB. Choose a smaller one.` });
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      if (Math.min(img.naturalWidth, img.naturalHeight) < 160) {
        URL.revokeObjectURL(url);
        return setMsg({ tone: "danger", text: "That photo is too small. Choose one at least 160 pixels wide." });
      }
      setPic({ url, w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setMsg({ tone: "danger", text: "That file could not be opened as a photo." });
    };
    img.src = url;
  }

  async function send(work: () => ReturnType<typeof removeAvatarAction>, fallback: string) {
    setBusy(true);
    try {
      const r = await work();
      if (!r?.ok) setMsg({ tone: "danger", text: r?.error ?? fallback });
      else {
        setMsg({ tone: "success", text: r.message ?? "Saved." });
        setPic(null);
        router.refresh();
      }
    } catch {
      setMsg({ tone: "danger", text: `${fallback} Check your connection and try again.` });
    }
    setSure(false);
    setBusy(false);
  }

  return (
    <div>
      {msg && (
        <Alert tone={msg.tone} className="mb-4">
          {msg.text}
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-5">
        <Avatar name={name} src={avatarUrl} size={96} className="shrink-0" />
        <div className="flex min-w-[9.5rem] flex-1 flex-wrap gap-2">
          <label className={buttonClass("primary", "md", "cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500")}>
            {avatarUrl ? "Change photo" : "Add a photo"}
            <input
              ref={file}
              type="file"
              accept={IMAGE_ACCEPT}
              className="sr-only"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {avatarUrl &&
            (sure ? (
              <>
                <Button type="button" variant="danger" loading={busy} onClick={() => send(removeAvatarAction, "The photo was not removed.")}>
                  Yes, remove it
                </Button>
                <Button type="button" variant="outline" onClick={() => setSure(false)} disabled={busy}>
                  Keep it
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" onClick={() => setSure(true)}>
                Remove
              </Button>
            ))}
          <p className="w-full text-xs text-ink-500">JPG, PNG or WebP. A clear photo of your face works best.</p>
        </div>
      </div>
      {pic && (
        <CropDialog
          pic={pic}
          busy={busy}
          onCancel={() => setPic(null)}
          onSave={(blob) => {
            const fd = new FormData();
            fd.set("photo", new File([blob], "photo.jpg", { type: "image/jpeg" }));
            return send(() => uploadAvatarAction(null, fd), "The photo was not saved.");
          }}
        />
      )}
    </div>
  );
}

function CropDialog({ pic, busy, onCancel, onSave }: { pic: Pic; busy: boolean; onCancel: () => void; onSave: (b: Blob) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const fit = VIEW / Math.min(pic.w, pic.h); // at zoom 1 the short side fills the square
  const [at, setAt] = useState<At>({ x: 0, y: 0, zoom: 1 });

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  /** Keeps the square fully covered: the photo can never be moved off it. */
  const keep = useCallback(
    (n: At): At => {
      const zoom = Math.min(4, Math.max(1, n.zoom));
      const mx = Math.max(0, (pic.w * fit * zoom - VIEW) / 2);
      const my = Math.max(0, (pic.h * fit * zoom - VIEW) / 2);
      return { zoom, x: Math.min(mx, Math.max(-mx, n.x)), y: Math.min(my, Math.max(-my, n.y)) };
    },
    [pic, fit],
  );
  const move = (dx: number, dy: number) => setAt((a) => keep({ ...a, x: a.x + dx, y: a.y + dy }));

  const onMove = (e: PointerEvent) => {
    if (!drag.current) return;
    move(e.clientX - drag.current.x, e.clientY - drag.current.y);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onKey = (e: KeyboardEvent) => {
    const by: Record<string, [number, number]> = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] };
    if (by[e.key]) {
      e.preventDefault();
      move(...by[e.key]);
    }
  };

  function save() {
    const img = ref.current!.querySelector("img")!;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = OUT;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#fff"; // a see-through PNG gets a white background, not black
    g.fillRect(0, 0, OUT, OUT);
    const k = (fit * at.zoom * OUT) / VIEW;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, OUT / 2 + (at.x * OUT) / VIEW - (pic.w * k) / 2, OUT / 2 + (at.y * OUT) / VIEW - (pic.h * k) / 2, pic.w * k, pic.h * k);
    canvas.toBlob((b) => b && onSave(b), "image/jpeg", 0.88);
  }

  return (
    <dialog
      ref={ref}
      className="tl-dialog"
      aria-labelledby="crop-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <div className="p-5">
        <h2 id="crop-title" className="text-lg font-bold text-ink-900">
          Position your photo
        </h2>
        <p className="mt-1 text-sm text-ink-600">Drag the photo, or use the arrow keys. The circle is what people see.</p>
        <div
          tabIndex={0}
          role="application"
          aria-label="Photo position. Use the arrow keys to move it."
          className="relative mx-auto mt-4 cursor-grab touch-none select-none overflow-hidden rounded-[var(--radius-md)] bg-ink-900 active:cursor-grabbing"
          style={{ width: VIEW, height: VIEW }}
          onKeyDown={onKey}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={pic.url}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
            style={{ width: pic.w * fit, height: pic.h * fit, transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px) scale(${at.zoom})` }}
          />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_200px_rgba(4,18,40,0.55)] ring-2 ring-white/80" />
        </div>
        <label className="mt-4 flex items-center gap-3 text-sm font-medium text-ink-700">
          Zoom
          <input type="range" min={1} max={4} step={0.02} value={at.zoom} onChange={(e) => setAt((a) => keep({ ...a, zoom: Number(e.target.value) }))} className="h-11 flex-1 accent-brand-600" />
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={save} loading={busy}>
            Save photo
          </Button>
        </div>
      </div>
    </dialog>
  );
}
