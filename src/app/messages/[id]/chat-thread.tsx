"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { Alert, Badge, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { formatNgn } from "@/lib/money";
import { makeOfferAction, pollConversationAction, reportMessageAction, respondToOfferAction, sendMessageAction, setBlockedAction, typingAction, type ChatView } from "@/server/chat-actions";

type Pkg = { id: string; title: string; priceNgn: string };
type Msg = ChatView["messages"][number];

const STATUS_TONE = { pending: "warning", accepted: "success", rejected: "danger", countered: "neutral", expired: "neutral", withdrawn: "neutral" } as const;
const POLL_MS = 4000;

type Clock = { tz: string; hour12: boolean };

function time(iso: string, c: Clock) {
  return new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short", timeZone: c.tz, ...(c.hour12 ? { hour12: true } : {}) }).format(new Date(iso));
}

export function ChatThread({ initial, packages, conversationId, clock }: { initial: ChatView; packages: Pkg[]; conversationId: string; clock: Clock }) {
  const [view, setView] = useState<ChatView>(initial);
  const [msgs, setMsgs] = useState<Msg[]>(initial.messages);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [showOffer, setShowOffer] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const lastAt = useRef<string | null>(initial.messages.at(-1)?.createdAt ?? null);
  const bottom = useRef<HTMLDivElement>(null);
  const lastTyping = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);

  const poll = useCallback(async () => {
    const r = await pollConversationAction(conversationId, lastAt.current);
    if (!r.ok || !r.data) return;
    const d = r.data;
    setView(d);
    if (d.messages.length) {
      setMsgs((cur) => {
        const seen = new Set(cur.map((m) => m.id));
        return [...cur, ...d.messages.filter((m) => !seen.has(m.id))];
      });
      lastAt.current = d.messages.at(-1)!.createdAt;
    }
  }, [conversationId]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void poll();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs.length]);

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("conversationId", conversationId);
    setSending(true);
    setError(null);
    const r = await sendMessageAction(fd);
    setSending(false);
    if (!r.ok) return setError(r.error);
    formRef.current?.reset();
    await poll();
  }

  async function answer(offerId: string, a: "accept" | "reject" | "withdraw") {
    setError(null);
    const r = await respondToOfferAction(offerId, a);
    if (!r.ok) setError(r.error);
    await poll();
  }

  async function toggleBlock() {
    const blocking = view.conversation.status !== "blocked";
    if (blocking && !window.confirm("Block this conversation? Neither of you will be able to send messages or offers.")) return;
    const r = await setBlockedAction(conversationId, blocking);
    if (!r.ok) setError(r.error);
    await poll();
  }

  const offers = new Map(view.offers.map((o) => [o.id, o] as const));
  const blocked = view.conversation.status === "blocked";
  const lastMine = [...msgs].reverse().find((m) => m.mine);
  const seen = lastMine && view.otherReadAt && view.otherReadAt >= lastMine.createdAt;

  return (
    <div className="flex flex-1 flex-col">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <Link href="/messages" className="text-sm text-brand-600 hover:underline">
            ← All messages
          </Link>
          <h1 className="text-xl font-bold text-ink-900">
            {view.otherName}
            {view.conversation.learnerName && <span className="text-base font-normal text-ink-500"> · lessons for {view.conversation.learnerName}</span>}
          </h1>
        </div>
        <div className="flex gap-2">
          {(!blocked || view.conversation.blockedByMe) && (
            <Button size="sm" variant="outline" onClick={toggleBlock}>
              {blocked ? "Unblock" : "Block"}
            </Button>
          )}
        </div>
      </div>
      {view.conversation.learnerName && view.side === "tutor" && <Alert tone="info" className="mb-3">You are talking to the learner&apos;s parent or guardian. Arrange everything with them.</Alert>}

      <div className="tl-card flex-1 space-y-3 overflow-y-auto p-4" style={{ minHeight: "50vh", maxHeight: "60vh" }} aria-live="polite" aria-label="Conversation">
        {msgs.length === 0 && <p className="text-center text-sm text-ink-500">Say hello, ask about availability, or make a price offer.</p>}
        {msgs.map((m) => {
          const offer = m.offerId ? offers.get(m.offerId) : undefined;
          if (m.kind === "system") {
            return (
              <p key={m.id} className="text-center text-xs text-ink-500">
                {m.body}
              </p>
            );
          }
          return (
            <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-[var(--radius-lg)] px-4 py-2 text-sm animate-rise ${m.mine ? "bg-brand-600 text-white" : "bg-ink-100 text-ink-900"}`}>
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                {m.attachmentDocId && (
                  <a href={`/api/documents/${m.attachmentDocId}`} target="_blank" rel="noreferrer" className="mt-1 block underline">
                    Open attachment
                  </a>
                )}
                {offer && m.kind === "offer" && (
                  <div className="mt-2 rounded bg-surface p-2 text-ink-800">
                    <div className="flex items-center justify-between gap-2">
                      <strong>{formatNgn(offer.amountNgn)}</strong>
                      <Badge tone={STATUS_TONE[offer.status]}>{offer.status}</Badge>
                    </div>
                    {offer.note && <p className="mt-1 text-xs">{offer.note}</p>}
                    {offer.status === "pending" && !offer.mine && !blocked && (
                      <div className="mt-2 flex gap-2">
                        <Button size="sm" onClick={() => answer(offer.id, "accept")}>
                          Accept
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => answer(offer.id, "reject")}>
                          Decline
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setShowOffer(true)}>
                          Counter
                        </Button>
                      </div>
                    )}
                    {offer.status === "pending" && offer.mine && (
                      <Button size="sm" variant="outline" className="mt-2" onClick={() => answer(offer.id, "withdraw")}>
                        Withdraw
                      </Button>
                    )}
                    {offer.status === "accepted" && view.side === "client" && (
                      <Link href={`/book/${offer.packageId}?agreement=${offer.id}`} className="mt-2 inline-block font-semibold text-brand-700 underline">
                        Book at this price
                      </Link>
                    )}
                  </div>
                )}
                <span className={`mt-1 block text-[11px] ${m.mine ? "text-white/80" : "text-ink-500"}`}>
                  {time(m.createdAt, clock)}
                  {!m.mine && (
                    <button type="button" className="ml-2 underline" onClick={() => setReporting(m.id)}>
                      Report
                    </button>
                  )}
                </span>
                {m.flaggedContact && <span className={`mt-1 block text-[11px] ${m.mine ? "text-white/90" : "text-warning-700"}`}>This message looks like it shares contact or bank details. Pay only through bookings on this site.</span>}
              </div>
            </div>
          );
        })}
        {view.otherTyping && <p className="text-xs text-ink-500">{view.otherName} is typing…</p>}
        {seen && <p className="text-right text-[11px] text-ink-500">Seen</p>}
        <div ref={bottom} />
      </div>

      {reporting && (
        <div className="tl-card mt-3 p-4">
          <ActionForm action={reportMessageAction} submitLabel="Send report" onSuccess={() => setReporting(null)}>
            <input type="hidden" name="messageId" value={reporting} />
            <Field label="What is wrong with this message?" name="reason">
              <Select id="reason" name="reason" defaultValue="inappropriate_content">
                <option value="harassment">Harassment or bullying</option>
                <option value="unsafe">Makes me or a child feel unsafe</option>
                <option value="off_platform_payment">Asks me to pay outside the site</option>
                <option value="fraud">Scam or fraud</option>
                <option value="inappropriate_content">Inappropriate content</option>
                <option value="other">Something else</option>
              </Select>
            </Field>
            <Field label="Details (optional)" name="details">
              <Textarea id="details" name="details" rows={2} maxLength={1000} />
            </Field>
            <p className="text-xs text-ink-500">Reporting lets our safety team read this conversation.</p>
          </ActionForm>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => setReporting(null)}>
            Cancel
          </Button>
        </div>
      )}

      {error && (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      )}

      {blocked ? (
        <Alert tone="warning" className="mt-3">
          This conversation is blocked. {view.conversation.blockedByMe ? "Unblock it to send messages again." : "You cannot send messages here."}
        </Alert>
      ) : (
        <>
          <form ref={formRef} onSubmit={send} className="mt-3 space-y-2">
            <label htmlFor="body" className="sr-only">
              Message
            </label>
            <Textarea
              id="body"
              name="body"
              rows={2}
              maxLength={2000}
              className="min-h-[70px]"
              placeholder="Write a message"
              onChange={() => {
                if (Date.now() - lastTyping.current > 3000) {
                  lastTyping.current = Date.now();
                  void typingAction(conversationId);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs text-ink-600">
                Attach a file (PDF or image)
                <input name="attachment" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="ml-2 text-xs" />
              </label>
              <div className="flex gap-2">
                {packages.length > 0 && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowOffer((v) => !v)}>
                    {showOffer ? "Close offer" : "Make an offer"}
                  </Button>
                )}
                <Button type="submit" size="sm" loading={sending} disabled={sending}>
                  Send
                </Button>
              </div>
            </div>
          </form>
          {showOffer && (
            <div className="tl-card mt-3 p-4">
              <ActionForm
                action={makeOfferAction}
                submitLabel="Send offer"
                resetOnSuccess
                onSuccess={() => {
                  setShowOffer(false);
                  void poll();
                }}
                className="grid gap-3 sm:grid-cols-2"
              >
                <input type="hidden" name="conversationId" value={conversationId} />
                <Field label="Package" name="packageId">
                  <Select id="packageId" name="packageId" required>
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} (advertised {formatNgn(p.priceNgn)})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Your price (₦)" name="amountNgn" help="Up to the advertised price. Offers expire after 48 hours.">
                  <Input id="amountNgn" name="amountNgn" type="number" min={500} step={100} required />
                  <FieldError name="amountNgn" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Note (optional)" name="note">
                    <Input id="note" name="note" maxLength={300} placeholder="e.g. for 8 sessions before WAEC" />
                  </Field>
                </div>
                <p className="text-xs text-ink-500 sm:col-span-2">Only an offer the other person accepts is binding, and only for booking that package here. The advertised price does not change.</p>
              </ActionForm>
            </div>
          )}
        </>
      )}
    </div>
  );
}
