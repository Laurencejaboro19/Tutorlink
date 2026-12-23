import Link from "next/link";
import type { ReactNode } from "react";
import { ACCESS_LABELS, ACCESS_TONES, ROLE_LABELS, type RoleState } from "@/server/access";
import { formatDate } from "@/lib/time";
import { Badge, Card, CardHeader, buttonClass, cn } from "./ui";

const MARK = { done: "✓", review: "…", todo: "–", problem: "!" } as const;
const MARK_CLASS = { done: "bg-teal-500 text-white", review: "bg-brand-100 text-brand-700", todo: "bg-ink-100 text-ink-500", problem: "bg-warning-100 text-warning-600" } as const;
const MARK_TEXT = { done: "done", review: "being checked", todo: "to do", problem: "needs attention" } as const;

const NEXT: Record<RoleState["status"], string> = {
  not_started: "Verification unlocks booking, messaging and the other protected features.",
  pending: "Finish the steps below and our team will do the rest.",
  under_review: "Nothing to do right now. We will notify you when it is decided.",
  needs_info: "Read the note below, then send what is missing.",
  approved: "",
  rejected: "Read the note below. You can send a new submission, or ask Support to look again.",
  suspended: "New bookings, messages and publishing are paused. Sessions already booked go ahead. Contact Support to ask for a review.",
  expired: "Verify again to get your access back. Sessions already booked go ahead.",
};

export function RoleSteps({ state }: { state: RoleState }) {
  return (
    <ul className="space-y-2">
      {state.components.map((c) => (
        <li key={c.key} className="flex items-start gap-3 text-sm">
          <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold", MARK_CLASS[c.state])} aria-hidden="true">
            {MARK[c.state]}
          </span>
          <span>
            <span className="font-medium text-ink-900">
              {c.label} <span className="sr-only">({MARK_TEXT[c.state]})</span>
            </span>
            {c.state !== "done" && c.note && <span className="block text-ink-500">{c.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Shown on every dashboard: where each role stands and what to do next. Quiet once approved. */
export function VerificationCards({ states, only, className }: { states: RoleState[]; only?: RoleState["role"][]; className?: string }) {
  const shown = states.filter((s) => (!only || only.includes(s.role)) && !s.approved);
  const done = states.filter((s) => (!only || only.includes(s.role)) && s.approved);
  if (!shown.length && !done.length) return null;
  return (
    <div className={cn("space-y-4", className)}>
      {done.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-600">
          {done.map((s) => (
            <Badge key={s.role} tone="success">
              ✓ Verified {ROLE_LABELS[s.role].toLowerCase()}
            </Badge>
          ))}
          {done[0].expiresAt && <span className="text-xs text-ink-500">until {formatDate(done[0].expiresAt)}</span>}
        </p>
      )}
      {shown.map((s) => (
        <Card key={s.role}>
          <CardHeader title={`${ROLE_LABELS[s.role]} verification`} description={NEXT[s.status]} action={<Badge tone={ACCESS_TONES[s.status]}>{ACCESS_LABELS[s.status]}</Badge>} />
          <div className="px-5 pb-5">
            {s.reason && <p className="mb-3 rounded-[var(--radius-md)] bg-ink-50 px-3 py-2 text-sm text-ink-700">{s.reason}</p>}
            <RoleSteps state={s} />
            <div className="mt-4 flex flex-wrap gap-2">
              {s.status !== "suspended" && s.status !== "under_review" && (
                <Link href="/verify" className={buttonClass("primary", "sm")}>
                  {s.status === "not_started" ? "Start verification" : "Continue verification"}
                </Link>
              )}
              <Link href="/support" className={buttonClass("ghost", "sm")}>
                Ask verification support
              </Link>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

/** Shown in place of a protected feature. Says what is locked, why, and the one next step. */
export function VerifyPrompt({ title, message, signedIn = true, next, children }: { title: string; message: string; signedIn?: boolean; next?: string; children?: ReactNode }) {
  return (
    <div className="tl-card flex flex-col items-center px-6 py-10 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      </span>
      <h2 className="text-lg font-semibold text-ink-900">{title}</h2>
      <p className="mt-1 max-w-md text-sm text-ink-600">{message}</p>
      {children}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {signedIn ? (
          <Link href="/verify" className={buttonClass("primary", "md")}>
            Go to verification
          </Link>
        ) : (
          <>
            <Link href="/register" className={buttonClass("primary", "md")}>
              Create a free account
            </Link>
            <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`} className={buttonClass("outline", "md")}>
              Sign in
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
