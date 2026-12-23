"use client";

import { useState } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { MomentParticles, Motif } from "@/components/moment-art";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { ANIMATIONS, contrast, eventWindow, HEX, MONTHS, MOTIFS, shadeStyle, WEEKDAYS, type DateRule, type Interaction, type Palette } from "@/lib/moments";
import { formatDate } from "@/lib/time";
import { saveEventAction } from "@/server/moments-actions";

export type EditorEvent = { id?: string; name: string; kind: "theme" | "announcement"; rule: DateRule; leadDays: number; tailDays: number; message: string; linkLabel: string | null; linkHref: string | null; palette: Palette; motif: string; animation: string; interaction: Interaction; priority: number; enabled: boolean; doodleUrl: string | null; heroUrl: string | null };

function Preview({ e, dark }: { e: EditorEvent; dark: boolean }) {
  const s = dark ? e.palette.dark : e.palette.light;
  const safe = { a: HEX.test(s.a) ? s.a : "#888888", b: HEX.test(s.b) ? s.b : "#888888", wash: HEX.test(s.wash) ? s.wash : dark ? "#111b2e" : "#ffffff" };
  const canvas = dark ? "#0b1322" : "#ffffff";
  return (
    <figure className={dark ? "dark" : undefined}>
      <div className="relative overflow-hidden rounded-[var(--radius-lg)] border border-ink-200" style={{ ...shadeStyle(safe), background: `linear-gradient(to bottom, ${safe.wash}, ${canvas})`, color: dark ? "#f1f4f9" : "#0f1b2d", ["--m-flake" as string]: dark ? "#dcecff" : "#9cc3ea" }}>
        <div className="relative flex h-11 items-center gap-2 px-3" style={{ background: dark ? "#111b2e" : "#ffffff" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-192.webp" alt="" width={34} height={24} />
          <Motif name={e.motif} size={18} className="absolute left-9 top-0.5 rotate-12" />
          <span className="text-sm font-bold">TutorLink-NG</span>
          <span className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: `linear-gradient(90deg, ${safe.a}, ${safe.b}, ${safe.a})` }} />
        </div>
        {e.heroUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={e.heroUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-20" />
        )}
        <div className="relative h-56 p-5">
          <MomentParticles key={e.animation} kind={e.animation} count={9} />
          <div className="relative flex items-center gap-4">
            {e.doodleUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={e.doodleUrl} alt="" className="h-16 w-auto object-contain" />
            ) : (
              <span className="relative inline-block h-16 w-[90px] shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/logo-192.webp" alt="" className="h-16 w-auto" />
                <Motif name={e.motif} size={34} className="absolute -right-2 -top-2 rotate-12" />
              </span>
            )}
            <p className="font-semibold">{e.message || "Your message"}</p>
          </div>
          <p className="relative mt-6 text-2xl font-bold">Trusted tutors near you</p>
          <span className="relative mt-4 inline-flex rounded-full px-3 py-1 text-xs font-bold" style={{ background: safe.a, color: "var(--m-ink)" }}>
            3 new
          </span>
        </div>
      </div>
      <figcaption className="mt-1.5 text-xs text-ink-500">{dark ? "Dark mode" : "Light mode"}</figcaption>
    </figure>
  );
}

export function EventEditor({ initial }: { initial: EditorEvent }) {
  const [e, setE] = useState(initial);
  const set = <K extends keyof EditorEvent>(k: K, v: EditorEvent[K]) => setE((x) => ({ ...x, [k]: v }));
  const shade = (mode: "light" | "dark", k: "a" | "b" | "wash", v: string) => setE((x) => ({ ...x, palette: { ...x.palette, [mode]: { ...x.palette[mode], [k]: v } } }));
  const r = e.rule;
  const num = (v: string) => Number(v) || 0;
  const window_ = (() => {
    try {
      return eventWindow(e);
    } catch {
      return null;
    }
  })();
  const i = e.interaction;
  const weak = HEX.test(e.palette.light.a) && contrast(e.palette.light.a, "#ffffff") < 3;
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
      <ActionForm action={saveEventAction} submitLabel={e.id ? "Save event" : "Create event"} className="tl-card space-y-5 p-5">
        {e.id && <input type="hidden" name="id" value={e.id} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name" required>
            <Input id="name" name="name" value={e.name} onChange={(x) => set("name", x.target.value)} maxLength={80} required />
            <FieldError name="name" />
          </Field>
          <Field label="What it does" name="kind">
            <Select id="kind" name="kind" value={e.kind} onChange={(x) => set("kind", x.target.value as EditorEvent["kind"])}>
              <option value="theme">Dress the whole site</option>
              <option value="announcement">Show a message only</option>
            </Select>
          </Field>
        </div>
        <fieldset className="space-y-3">
          <legend className="tl-label">When</legend>
          <div className="grid gap-3 sm:grid-cols-4">
            <Select name="ruleType" value={r.type} aria-label="Kind of date" className="sm:col-span-2" onChange={(x) => set("rule", { fixed: { type: "fixed", month: 1, day: 1 }, easter: { type: "easter", offset: 0 }, nth: { type: "nth", month: 1, weekday: 1, n: 1 }, dates: { type: "dates", from: "", to: "" } }[x.target.value as DateRule["type"]] as DateRule)}>
              <option value="fixed">The same date every year</option>
              <option value="easter">Counted from Easter</option>
              <option value="nth">A weekday in a month</option>
              <option value="dates">Dates I choose</option>
            </Select>
            {r.type === "fixed" && (
              <>
                <Select name="month" value={r.month} aria-label="Month" onChange={(x) => set("rule", { ...r, month: num(x.target.value) })}>
                  {MONTHS.map((m, k) => <option key={m} value={k + 1}>{m}</option>)}
                </Select>
                <Input name="day" type="number" min={1} max={31} value={r.day} aria-label="Day" onChange={(x) => set("rule", { ...r, day: num(x.target.value) })} />
              </>
            )}
            {r.type === "easter" && <Input name="offset" type="number" min={-60} max={60} value={r.offset} aria-label="Days after Easter Sunday (minus for before)" onChange={(x) => set("rule", { ...r, offset: num(x.target.value) })} />}
            {r.type === "nth" && (
              <>
                <Select name="month" value={r.month} aria-label="Month" onChange={(x) => set("rule", { ...r, month: num(x.target.value) })}>
                  {MONTHS.map((m, k) => <option key={m} value={k + 1}>{m}</option>)}
                </Select>
                <Select name="n" value={r.n} aria-label="Which one" onChange={(x) => set("rule", { ...r, n: num(x.target.value) })}>
                  {[[1, "First"], [2, "Second"], [3, "Third"], [4, "Fourth"], [-1, "Last"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
                <Select name="weekday" value={r.weekday} aria-label="Weekday" onChange={(x) => set("rule", { ...r, weekday: num(x.target.value) })}>
                  {WEEKDAYS.map((w, k) => <option key={w} value={k}>{w}</option>)}
                </Select>
              </>
            )}
            {r.type === "dates" && (
              <>
                <Input name="from" type="date" value={r.from} aria-label="First day" onChange={(x) => set("rule", { ...r, from: x.target.value })} required />
                <Input name="to" type="date" value={r.to} aria-label="Last day" onChange={(x) => set("rule", { ...r, to: x.target.value })} required />
              </>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Days before" name="leadDays"><Input id="leadDays" name="leadDays" type="number" min={0} max={60} value={e.leadDays} onChange={(x) => set("leadDays", num(x.target.value))} /></Field>
            <Field label="Days after" name="tailDays"><Input id="tailDays" name="tailDays" type="number" min={0} max={60} value={e.tailDays} onChange={(x) => set("tailDays", num(x.target.value))} /></Field>
            <Field label="Priority (0 to 100)" name="priority"><Input id="priority" name="priority" type="number" min={0} max={100} value={e.priority} onChange={(x) => set("priority", num(x.target.value))} /></Field>
          </div>
          <p className="tl-help" role="status">{window_ ? `${window_.running ? "Running now, until" : "Next:"} ${window_.running ? formatDate(window_.to) : `${formatDate(window_.from)} to ${formatDate(window_.to)}`}` : "These dates have passed or are not complete."}</p>
        </fieldset>
        <Field label="Message" name="message" required>
          <Textarea id="message" name="message" value={e.message} onChange={(x) => set("message", x.target.value)} maxLength={200} className="!min-h-[64px]" required />
          <FieldError name="message" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Link words" name="linkLabel"><Input id="linkLabel" name="linkLabel" value={e.linkLabel ?? ""} onChange={(x) => set("linkLabel", x.target.value)} maxLength={40} /></Field>
          <Field label="Link address" name="linkHref"><Input id="linkHref" name="linkHref" value={e.linkHref ?? ""} onChange={(x) => set("linkHref", x.target.value)} placeholder="/challenges" /></Field>
          <Field label="Drawing" name="motif">
            <Select id="motif" name="motif" value={e.motif} onChange={(x) => set("motif", x.target.value)}>
              {Object.entries(MOTIFS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Animation" name="animation">
            <Select id="animation" name="animation" value={e.animation} onChange={(x) => set("animation", x.target.value)}>
              {Object.entries(ANIMATIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
        </div>
        {(["light", "dark"] as const).map((mode) => (
          <fieldset key={mode}>
            <legend className="tl-label">{mode === "light" ? "Colours in light mode" : "Colours in dark mode"}</legend>
            <div className="grid grid-cols-3 gap-3">
              {([["a", "Main"], ["b", "Second"], ["wash", "Background"]] as const).map(([k, l]) => (
                <label key={k} className="text-xs text-ink-600">
                  {l}
                  <input type="color" name={`${mode[0]}${k === "wash" ? "w" : k}`} value={HEX.test(e.palette[mode][k]) ? e.palette[mode][k] : "#888888"} onChange={(x) => shade(mode, k, x.target.value)} className="mt-1 block h-11 w-full cursor-pointer rounded-[var(--radius-md)] border border-ink-200 bg-surface p-1" />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        {weak && <p className="tl-help">The main colour is pale on white. A darker one is easier to see.</p>}
        <fieldset className="space-y-3">
          <legend className="tl-label">When someone taps the doodle</legend>
          <Select name="iType" value={i.type} aria-label="Doodle action" onChange={(x) => set("interaction", { none: { type: "none" }, fact: { type: "fact", title: "", text: "" }, quiz: { type: "quiz", question: "", options: ["", "", "", ""], answer: 0, explanation: "" }, challenge: { type: "challenge" } }[x.target.value as Interaction["type"]] as Interaction)}>
            <option value="none">Nothing</option>
            <option value="fact">Show a fact</option>
            <option value="quiz">Ask one question</option>
            <option value="challenge">Open Today&apos;s Challenge</option>
          </Select>
          {i.type === "fact" && (
            <>
              <Input name="iTitle" value={i.title} onChange={(x) => set("interaction", { ...i, title: x.target.value })} placeholder="Title" aria-label="Fact title" maxLength={100} />
              <Textarea name="iText" value={i.text} onChange={(x) => set("interaction", { ...i, text: x.target.value })} placeholder="The fact" aria-label="Fact" maxLength={500} className="!min-h-[80px]" />
            </>
          )}
          {i.type === "quiz" && (
            <>
              <Input name="iQuestion" value={i.question} onChange={(x) => set("interaction", { ...i, question: x.target.value })} placeholder="Question" aria-label="Question" maxLength={200} />
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="flex items-center gap-3">
                  <input type="radio" name="iAnswer" value={k} checked={i.answer === k} onChange={() => set("interaction", { ...i, answer: k })} aria-label={`Answer ${k + 1} is right`} className="h-5 w-5 accent-brand-600" />
                  <Input name={`o${k}`} value={i.options[k] ?? ""} onChange={(x) => set("interaction", { ...i, options: [0, 1, 2, 3].map((n) => (n === k ? x.target.value : (i.options[n] ?? ""))) })} placeholder={`Answer ${k + 1}`} aria-label={`Answer ${k + 1}`} maxLength={100} />
                </div>
              ))}
              <Input name="iExplanation" value={i.explanation} onChange={(x) => set("interaction", { ...i, explanation: x.target.value })} placeholder="Explanation" aria-label="Explanation" maxLength={300} />
            </>
          )}
        </fieldset>
        <Checkbox name="enabled" checked={e.enabled} onChange={(x) => set("enabled", x.target.checked)} label="Switched on" />
      </ActionForm>
      <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <Preview e={e} dark={false} />
        <Preview e={e} dark />
      </div>
    </div>
  );
}
