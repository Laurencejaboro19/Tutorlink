"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { Button, Checkbox, cn, Field, Input, Select } from "@/components/ui";
import { DYNAMIC, renderNewsletter, SAMPLE, validateBlocks, type Block, type DynamicData, type DynamicKey } from "@/lib/newsletter-blocks";
import { audienceCountAction, newsletterImageAction } from "@/server/newsletter-actions";
import type { ActionResult } from "@/lib/result";

type Action = (p: ActionResult<{ redirectTo?: string; [k: string]: unknown }> | null, fd: FormData) => Promise<ActionResult<{ redirectTo?: string; [k: string]: unknown }> | null>;
export type ComposerValue = { subject: string; preheader: string; blocks: Block[]; audience: string[] };

const NEW: Record<Block["type"], { label: string; make: () => Block }> = {
  heading: { label: "Heading", make: () => ({ type: "heading", text: "" }) },
  text: { label: "Text", make: () => ({ type: "text", text: "" }) },
  image: { label: "Picture", make: () => ({ type: "image", assetId: "", alt: "" }) },
  button: { label: "Button", make: () => ({ type: "button", label: "", url: "" }) },
  divider: { label: "Line", make: () => ({ type: "divider" }) },
  dynamic: { label: "Live list", make: () => ({ type: "dynamic", source: "today_challenge" }) },
};

function TextTools({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  function wrap(before: string, after: string, fallback: string) {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const mid = value.slice(a, b) || fallback;
    onChange(value.slice(0, a) + before + mid + after + value.slice(b));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + before.length, a + before.length + mid.length);
    });
  }
  function list() {
    const el = ref.current;
    if (!el) return;
    const a = value.lastIndexOf("\n", el.selectionStart - 1) + 1;
    const b = el.selectionEnd;
    onChange(value.slice(0, a) + (value.slice(a, b) || "First point").split("\n").map((l) => (l.startsWith("- ") ? l : `- ${l}`)).join("\n") + value.slice(b));
  }
  const tool = "min-h-9 rounded-[var(--radius-sm)] px-2.5 text-sm text-ink-700 hover:bg-ink-100";
  return (
    <div className="rounded-[var(--radius-md)] border border-ink-200">
      <div className="flex flex-wrap gap-1 border-b border-ink-100 p-1" role="toolbar" aria-label="Text formatting">
        <button type="button" className={cn(tool, "font-bold")} onClick={() => wrap("**", "**", "bold words")}>Bold</button>
        <button type="button" className={cn(tool, "italic")} onClick={() => wrap("*", "*", "italic words")}>Italic</button>
        <button type="button" className={tool} onClick={() => wrap("[", "](https://)", "link words")}>Link</button>
        <button type="button" className={tool} onClick={list}>List</button>
        <button type="button" className={tool} onClick={() => wrap("{{first_name}}", "", "")}>First name</button>
      </div>
      <textarea ref={ref} id={id} value={value} onChange={(e) => onChange(e.target.value)} maxLength={5000} aria-label="Text" className="block min-h-[130px] w-full resize-y rounded-b-[var(--radius-md)] bg-surface p-3 text-[15px] focus:outline-none" />
    </div>
  );
}

type ImageBlock = Extract<Block, { type: "image" }>;
function PictureBlock({ b, set }: { b: ImageBlock; set: (patch: Partial<ImageBlock>) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("alt", b.alt);
    const r = await newsletterImageAction(fd);
    setBusy(false);
    if (r.ok && r.data) set({ assetId: r.data.id });
    else setError(r.ok ? "The picture was not saved." : r.error);
  }
  return (
    <div className="space-y-2">
      <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Picture" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} className="block w-full text-sm" />
      {busy && <p className="text-xs text-ink-500">Uploading…</p>}
      {error && <p className="tl-error" role="alert">{error}</p>}
      <Input value={b.alt} onChange={(e) => set({ alt: e.target.value })} placeholder="Describe the picture for people who cannot see it" aria-label="Description" maxLength={200} />
      <Input value={b.href ?? ""} onChange={(e) => set({ href: e.target.value || undefined })} placeholder="Link when tapped (optional)" aria-label="Link" />
    </div>
  );
}

export function Composer({ action, hidden, initial, segments, dynamic, baseUrl, submitLabel, lockAudience, extra, name, alsoNotify }: { action: Action; hidden: Record<string, string>; initial: ComposerValue; segments: Record<string, string>; dynamic: DynamicData; baseUrl: string; submitLabel: string; lockAudience?: boolean; extra?: React.ReactNode; name?: string; alsoNotify?: boolean }) {
  const [v, setV] = useState(initial);
  const [wide, setWide] = useState(false);
  const [count, setCount] = useState<{ matching: number; willReceive: number; optIn: boolean } | null>(null);
  const key = v.audience.join();
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(async () => {
      const r = await audienceCountAction(key ? key.split(",") : []);
      if (live && r.ok && r.data) setCount(r.data);
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [key]);
  const setBlock = (i: number, b: Block) => setV((x) => ({ ...x, blocks: x.blocks.map((o, j) => (j === i ? b : o)) }));
  const move = (i: number, d: number) =>
    setV((x) => {
      const blocks = [...x.blocks];
      [blocks[i], blocks[i + d]] = [blocks[i + d], blocks[i]];
      return { ...x, blocks };
    });
  const shown = useMemo(() => renderNewsletter({ subject: v.subject, preheader: v.preheader, blocks: v.blocks.filter((b) => b.type !== "image" || b.assetId), values: SAMPLE, dynamic, baseUrl }), [v, dynamic, baseUrl]);
  const problem = validateBlocks(v.blocks);
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <ActionForm action={action} submitLabel={submitLabel} className="tl-card space-y-5 p-5">
        {Object.entries(hidden).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}
        <input type="hidden" name="blocks" value={JSON.stringify(v.blocks)} />
        {name !== undefined && (
          <Field label="Name for staff" name="name" help="Only staff see this.">
            <Input id="name" name="name" defaultValue={name} maxLength={120} />
          </Field>
        )}
        <Field label="Subject" name="subject" required>
          <Input id="subject" name="subject" value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} maxLength={150} required />
          <FieldError name="subject" />
        </Field>
        <Field label="Preview line" name="preheader" help="Shown after the subject in the inbox.">
          <Input id="preheader" name="preheader" value={v.preheader} onChange={(e) => setV({ ...v, preheader: e.target.value })} maxLength={200} />
        </Field>
        <fieldset disabled={lockAudience}>
          <legend className="tl-label">Readers</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {Object.entries(segments).map(([k, l]) => (
              <Checkbox key={k} label={l} checked={v.audience.includes(k)} onChange={(e) => setV({ ...v, audience: e.target.checked ? [...v.audience, k] : v.audience.filter((a) => a !== k) })} />
            ))}
          </div>
        </fieldset>
        {v.audience.map((a) => <input key={a} type="hidden" name="audience[]" value={a} />)}
        <p className="text-sm text-ink-700" role="status">
          {count ? (
            <>
              <strong>{count.willReceive.toLocaleString("en-NG")}</strong> {count.willReceive === 1 ? "person gets" : "people get"} this, once each.
              {count.matching > count.willReceive && ` ${count.matching.toLocaleString("en-NG")} match; the others ${count.optIn ? "have not said yes to newsletters" : "unsubscribed or cannot be reached"}.`}
            </>
          ) : (
            "Counting readers…"
          )}
        </p>
        <div className="space-y-3">
          <p className="tl-label !mb-0">Content</p>
          {v.blocks.map((b, i) => (
            <div key={i} className="rounded-[var(--radius-md)] border border-ink-100 bg-ink-50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-ink-600">{NEW[b.type].label}</span>
                <span className="flex gap-1">
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up" className="min-h-9 min-w-9 rounded text-ink-600 hover:bg-ink-100 disabled:opacity-30">↑</button>
                  <button type="button" disabled={i === v.blocks.length - 1} onClick={() => move(i, 1)} aria-label="Move down" className="min-h-9 min-w-9 rounded text-ink-600 hover:bg-ink-100 disabled:opacity-30">↓</button>
                  <button type="button" onClick={() => setV({ ...v, blocks: v.blocks.filter((_, j) => j !== i) })} aria-label="Remove" className="min-h-9 min-w-9 rounded text-danger-600 hover:bg-ink-100">×</button>
                </span>
              </div>
              {b.type === "heading" && <Input value={b.text} onChange={(e) => setBlock(i, { ...b, text: e.target.value })} aria-label="Heading" maxLength={150} />}
              {b.type === "text" && <TextTools id={`t${i}`} value={b.text} onChange={(text) => setBlock(i, { ...b, text })} />}
              {b.type === "image" && <PictureBlock b={b} set={(patch) => setV((x) => ({ ...x, blocks: x.blocks.map((o, j) => (j === i && o.type === "image" ? { ...o, ...patch } : o)) }))} />}
              {b.type === "button" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input value={b.label} onChange={(e) => setBlock(i, { ...b, label: e.target.value })} placeholder="Words on the button" aria-label="Button words" maxLength={60} />
                  <Input value={b.url} onChange={(e) => setBlock(i, { ...b, url: e.target.value })} placeholder="/challenges or https://" aria-label="Button address" />
                </div>
              )}
              {b.type === "dynamic" && (
                <>
                  <Select value={b.source} onChange={(e) => setBlock(i, { ...b, source: e.target.value as DynamicKey })} aria-label="What to show">
                    {Object.entries(DYNAMIC).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </Select>
                  <p className="tl-help">Filled in when it is sent. Left out if there is nothing to show{dynamic[b.source]?.items.length ? "" : ", as now"}.</p>
                </>
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {Object.values(NEW).map((n) => (
              <Button key={n.label} type="button" size="sm" variant="outline" onClick={() => setV({ ...v, blocks: [...v.blocks, n.make()] })}>
                + {n.label}
              </Button>
            ))}
          </div>
          {problem && <p className="tl-help">{problem}</p>}
        </div>
        {alsoNotify !== undefined && <Checkbox name="alsoNotify" defaultChecked={alsoNotify} label="Also show it in the app, and as a push where people allow it" />}
        {extra}
      </ActionForm>
      <div className="xl:sticky xl:top-20 xl:self-start">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-semibold text-ink-900">Preview</p>
          <div className="flex gap-1" role="group" aria-label="Preview size">
            <Button type="button" size="sm" variant={wide ? "outline" : "primary"} onClick={() => setWide(false)}>Phone</Button>
            <Button type="button" size="sm" variant={wide ? "primary" : "outline"} onClick={() => setWide(true)}>Computer</Button>
          </div>
        </div>
        <div className="mx-auto overflow-hidden rounded-[var(--radius-lg)] border border-ink-200 bg-white" style={{ maxWidth: wide ? 640 : 360 }}>
          <div className="border-b border-[#e4e8ee] px-4 py-2 text-sm text-[#1f2733]">
            <strong>{shown.subject || "Subject"}</strong> <span className="text-[#5b6676]">{v.preheader}</span>
          </div>
          {/* Built by renderNewsletter, which escapes everything a writer types. */}
          <div className="max-h-[70vh] overflow-y-auto" onClickCapture={(e) => (e.target as HTMLElement).closest("a") && e.preventDefault()} dangerouslySetInnerHTML={{ __html: shown.body }} />
        </div>
      </div>
    </div>
  );
}
