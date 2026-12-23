"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, buttonClass, cn } from "@/components/ui";
import { finishGameAction, startGameAction } from "@/server/engagement-actions";

type Item = { prompt: string; options: string[] | null };
type Result = { score: number; maxScore: number; qualified: boolean; newDay: boolean; streak: number; late: boolean; answers: { prompt: string; yours: string; answer: string; correct: boolean }[] };
type Phase = { at: "idle" } | { at: "play"; id: string; items: Item[]; ends: number } | { at: "done"; result: Result };

export function GameClient({ game, seconds, count }: { game: string; seconds: number; count: number }) {
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [answers, setAnswers] = useState<string[]>([]);
  const [i, setI] = useState(0);
  const [left, setLeft] = useState(seconds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef(false);

  const finish = useCallback(async (id: string, given: string[]) => {
    if (sent.current) return;
    sent.current = true;
    setBusy(true);
    const r = await finishGameAction(id, given);
    setBusy(false);
    if (r.ok && r.data) setPhase({ at: "done", result: r.data });
    else {
      setError(r.ok ? "Something went wrong." : r.error);
      setPhase({ at: "idle" });
    }
  }, []);

  async function start() {
    setBusy(true);
    setError(null);
    const r = await startGameAction(game);
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.ok ? "Something went wrong." : r.error);
    sent.current = false;
    setAnswers(Array(r.data.items.length).fill(""));
    setI(0);
    setLeft(seconds);
    setPhase({ at: "play", id: r.data.id, items: r.data.items, ends: Date.now() + seconds * 1000 });
  }

  // The latest answers, for the timer to send when time runs out.
  const latest = useRef(answers);
  useEffect(() => {
    latest.current = answers;
  }, [answers]);

  useEffect(() => {
    if (phase.at !== "play") return;
    const t = window.setInterval(() => {
      const s = Math.max(0, Math.ceil((phase.ends - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) void finish(phase.id, latest.current);
    }, 250);
    return () => window.clearInterval(t);
  }, [phase, finish]);

  useEffect(() => {
    if (phase.at === "play" && phase.items[i]?.options === null) input.current?.focus();
  }, [phase, i]);

  function answer(value: string) {
    if (phase.at !== "play") return;
    const next = answers.map((a, j) => (j === i ? value : a));
    setAnswers(next);
    if (i + 1 < phase.items.length) setI(i + 1);
    else void finish(phase.id, next);
  }

  if (phase.at === "idle") {
    return (
      <div className="tl-card p-6 text-center">
        {error && (
          <Alert tone="danger" className="mb-4 text-left">
            {error}
          </Alert>
        )}
        <p className="text-ink-700">
          {count} questions in {seconds} seconds. Get half of them right and today counts towards your streak.
        </p>
        <Button className="mt-5" size="lg" variant="secondary" onClick={start} loading={busy}>
          Start
        </Button>
      </div>
    );
  }

  if (phase.at === "done") {
    const r = phase.result;
    return (
      <div className="tl-card overflow-hidden">
        <div className="p-6 text-center">
          <p className="text-4xl font-extrabold tabular-nums text-ink-900">
            {r.score}/{r.maxScore}
          </p>
          <p className="mt-2 text-ink-700" role="status">
            {r.newDay ? `Today counts. Your streak is ${r.streak} day${r.streak === 1 ? "" : "s"}.` : r.qualified ? "Well played. Today already counted." : r.late ? "Time ran out before the answers arrived." : "Not enough right answers to count this time. Try another round."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={start} loading={busy}>
              Play again
            </Button>
            <Link href="/dashboard/365" className={buttonClass("outline", "md")}>
              Back to TutorLink 365
            </Link>
          </div>
        </div>
        <ul className="divide-y divide-ink-100 border-t border-ink-100 text-sm">
          {r.answers.map((a, j) => (
            <li key={j} className="flex items-start justify-between gap-3 px-5 py-3">
              <span className="text-ink-700">{a.prompt}</span>
              <span className={cn("shrink-0 text-right font-semibold", a.correct ? "text-success-600" : "text-danger-600")}>
                {a.correct ? "✓ " : a.yours ? `${a.yours} ✗ ` : "✗ "}
                {!a.correct && <span className="block font-normal text-ink-600">Answer: {a.answer}</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const item = phase.items[i];
  return (
    <div className="tl-card p-5">
      <div className="mb-4 flex items-center justify-between text-sm">
        <span className="font-semibold text-ink-700">
          {i + 1} of {phase.items.length}
        </span>
        <span className={cn("font-semibold tabular-nums", left <= 10 ? "text-danger-600" : "text-ink-700")} role="timer" aria-live={left <= 10 ? "assertive" : "off"}>
          {left}s
        </span>
      </div>
      <div className="mb-6 h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
        <div className="h-full origin-left bg-teal-500 transition-transform duration-300 ease-linear" style={{ transform: `scaleX(${left / seconds})` }} />
      </div>
      <p className="mb-6 text-center text-2xl font-bold text-ink-900" key={i}>
        {item.prompt}
      </p>
      {item.options ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {item.options.map((o) => (
            <button key={o} type="button" disabled={busy} onClick={() => answer(o)} className="min-h-[52px] rounded-[var(--radius-md)] border border-ink-200 px-4 py-3 text-left font-medium text-ink-900 transition-colors hover:border-brand-400 hover:bg-brand-50 active:scale-[0.99]">
              {o}
            </button>
          ))}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            answer(answers[i]);
          }}
          className="flex gap-2"
        >
          <input ref={input} className="tl-input text-center text-lg" value={answers[i]} onChange={(e) => setAnswers(answers.map((a, j) => (j === i ? e.target.value : a)))} inputMode={game === "maths_sprint" ? "numeric" : "text"} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="Your answer" maxLength={40} />
          <Button type="submit" loading={busy}>
            {i + 1 < phase.items.length ? "Next" : "Finish"}
          </Button>
        </form>
      )}
      <button type="button" className="mx-auto mt-5 block text-sm font-semibold text-ink-500 hover:text-ink-900" disabled={busy} onClick={() => answer("")}>
        Skip
      </button>
    </div>
  );
}
