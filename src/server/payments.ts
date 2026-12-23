import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { payments, payouts, refunds, users, webhookEvents } from "@/db/schema";
import { appUrl } from "@/lib/email";
import { compareNgn, ngn, percentOf, minNgn, type Ngn } from "@/lib/money";
import { audit } from "@/lib/audit";
import { DomainError } from "@/lib/result";
import { getSetting } from "@/lib/settings";
import { onBookingPaid, onBookingPaymentFailed } from "./bookings";
import { flutterwaveConfigured, fetchTransfer, initializePayment, verifyByReference, verifyTransaction, type ProviderTransfer, type VerifiedTransaction } from "./flutterwave";
import { postLedger } from "./ledger";
import { markPayoutCompleted, markPayoutFailed } from "./payouts";
import { onProductPaid, onProductPaymentFailed } from "./product-orders";
import { onSubscriptionPaid, onSubscriptionPaymentFailed } from "./subscriptions";
import { assertFeature } from "@/lib/features";

/**
 * Payment lifecycle (all state changes happen here, on the server):
 *   initiated ─(verify ok)─▶ successful ─▶ (refunds) partially_refunded | refunded
 *             └(verify failed/cancelled)─▶ failed | cancelled
 *
 * Verification sources: (1) the redirect callback — we take tx id/ref from the URL and call
 * Flutterwave's verify endpoint; (2) the webhook — hash-checked, then re-verified. Both paths
 * converge in `applyVerification`, which is idempotent and transactional, so order and
 * duplication of events do not matter. A browser redirect is never treated as proof.
 *
 * Money that arrives after a checkout was closed here (people pay late, or fail once and pay on
 * the second try) is still accepted when the provider says it is real. If what it paid for can
 * no longer be delivered, a refund request is opened for finance, so it is never kept quietly.
 */

export function newReference(prefix: "BK" | "SUB" | "PRD") {
  return `TL-${prefix}-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function createPaymentIntent(input: {
  userId: string;
  purpose: "booking" | "subscription" | "product";
  bookingId?: string;
  subscriptionId?: string;
  productOrderId?: string;
  amountNgn: Ngn;
  title: string;
  description: string;
  tx?: Tx;
}) {
  const exec = input.tx ?? db;
  const reference = newReference(({ booking: "BK", subscription: "SUB", product: "PRD" } as const)[input.purpose]);
  const [payment] = await exec
    .insert(payments)
    .values({
      reference,
      userId: input.userId,
      purpose: input.purpose,
      bookingId: input.bookingId ?? null,
      subscriptionId: input.subscriptionId ?? null,
      productOrderId: input.productOrderId ?? null,
      amountNgn: input.amountNgn,
      status: "initiated",
    })
    .returning();
  return payment;
}

/** Ask Flutterwave for a hosted checkout link for an `initiated` payment. */
export async function checkoutUrlFor(paymentId: string): Promise<string> {
  const payment = await db.query.payments.findFirst({ where: eq(payments.id, paymentId) });
  if (!payment) throw new DomainError("Payment not found.");
  if (payment.status !== "initiated") throw new DomainError(`This payment is already ${payment.status}.`);
  await assertFeature("payments");
  if (payment.checkoutUrl) return payment.checkoutUrl;
  const user = await db.query.users.findFirst({ where: eq(users.id, payment.userId) });
  if (!user) throw new DomainError("User not found.");
  const [title, description] = { booking: ["TutorLink-NG session", "Tutoring session payment"], subscription: ["TutorLink-NG subscription", "Monthly tutor plan"], product: ["TutorLink-NG learning material", "Learning material"] }[payment.purpose];
  const { link } = await initializePayment({
    txRef: payment.reference,
    amount: payment.amountNgn,
    customer: { email: user.email, name: user.fullName, phonenumber: user.phone },
    redirectUrl: appUrl(`/payments/callback?ref=${encodeURIComponent(payment.reference)}`),
    title,
    description,
    meta: { payment_id: payment.id, purpose: payment.purpose },
  });
  await db.update(payments).set({ checkoutUrl: link, updatedAt: new Date() }).where(eq(payments.id, payment.id));
  return link;
}

/** Fetch the authoritative status for a reference and apply it. Used by the callback page. */
export async function reconcileByReference(reference: string, transactionId?: string | null) {
  const payment = await db.query.payments.findFirst({ where: eq(payments.reference, reference) });
  if (!payment) throw new DomainError("Unknown payment reference.");
  // Already settled; idempotent. A closed checkout is looked at again only when the provider sent a transaction back.
  if (payment.status !== "initiated" && !(transactionId && isClosed(payment.status))) return payment;
  let verified: VerifiedTransaction | null = null;
  try {
    verified = transactionId ? await verifyTransaction(transactionId) : await verifyByReference(reference);
  } catch (e) {
    // Provider error or transaction not found yet: leave as initiated, surface to UI.
    console.warn("verify failed", reference, e instanceof Error ? e.message : e);
    return payment;
  }
  return applyVerification(verified);
}

/** Core idempotent settlement. Returns the payment row after applying. */
export async function applyVerification(v: VerifiedTransaction) {
  return db.transaction(async (tx) => {
    // Lock the payment row so concurrent webhook + callback can't double-apply.
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.reference, v.tx_ref))
      .for("update");
    if (!payment) throw new DomainError("Unknown payment reference.");
    const late = isClosed(payment.status);
    if (payment.status !== "initiated" && !(late && v.status === "successful")) return payment;

    const amountOk = v.currency === "NGN" && compareNgn(ngn(v.amount), payment.amountNgn) >= 0;
    const success = v.status === "successful" && amountOk;

    if (!success && late) return payment;
    if (!success) {
      const reason = v.status !== "successful" ? `Provider status: ${v.status}${v.processor_response ? ` (${v.processor_response})` : ""}` : `Amount/currency mismatch: paid ${v.amount} ${v.currency}, expected ${payment.amountNgn} NGN`;
      const [updated] = await tx
        .update(payments)
        .set({
          status: v.status === "cancelled" ? "cancelled" : "failed",
          providerTxId: String(v.id),
          providerRef: v.flw_ref,
          verificationPayload: v as object,
          verifiedAt: new Date(),
          failureReason: reason,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, payment.id))
        .returning();
      if (payment.purpose === "booking" && payment.bookingId) await onBookingPaymentFailed(tx, payment.bookingId, updated);
      if (payment.purpose === "subscription" && payment.subscriptionId) await onSubscriptionPaymentFailed(tx, payment.subscriptionId, updated);
      if (payment.purpose === "product" && payment.productOrderId) await onProductPaymentFailed(tx, payment.productOrderId, updated);
      return updated;
    }

    const feePct = await getSetting("payments.processing_fee_pct");
    const feeCap = ngn(await getSetting("payments.processing_fee_cap_ngn"));
    const providerFee = v.app_fee ? ngn(v.app_fee) : minNgn(percentOf(payment.amountNgn, feePct), feeCap);

    const [updated] = await tx
      .update(payments)
      .set({
        status: "successful",
        providerTxId: String(v.id),
        providerRef: v.flw_ref,
        providerFeeNgn: providerFee,
        failureReason: null,
        verificationPayload: v as object,
        verifiedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(payments.id, payment.id))
      .returning();

    await postLedger(tx, [
      { kind: "payment_received", amountNgn: payment.amountNgn, paymentId: payment.id, bookingId: payment.bookingId, subscriptionId: payment.subscriptionId, productOrderId: payment.productOrderId, userId: payment.userId, idempotencyKey: `pay:${payment.id}:received`, memo: `Flutterwave ${v.flw_ref}` },
      { kind: "processing_fee", amountNgn: `-${providerFee}`, paymentId: payment.id, productOrderId: payment.productOrderId, idempotencyKey: `pay:${payment.id}:fee`, memo: "Provider processing fee" },
    ]);

    let delivered = !late;
    if (payment.purpose === "booking" && payment.bookingId && !late) await onBookingPaid(tx, payment.bookingId, updated);
    if (payment.purpose === "subscription" && payment.subscriptionId && !late) await onSubscriptionPaid(tx, payment.subscriptionId, updated);
    if (payment.purpose === "product" && payment.productOrderId) delivered = await onProductPaid(tx, payment.productOrderId, updated);
    if (!delivered) {
      // The slot, plan or product was released before the money came. Finance sends it back.
      const what = { booking: "the booking was released", subscription: "the plan request was closed", product: "the order was closed" }[payment.purpose];
      await tx.insert(refunds).values({ paymentId: payment.id, bookingId: payment.bookingId, requestedBy: payment.userId, amountNgn: payment.amountNgn, reason: `Paid after ${what}` });
      await audit({ actorId: null, actorRole: "system", action: "payment.late", targetType: "payment", targetId: payment.id, after: { reference: payment.reference } }, tx);
    }
    return updated;
  });
}

/**
 * Webhook entry point. Records the raw event with a unique key, re-verifies with the
 * provider, applies. Returns a short outcome for the HTTP response.
 */
export async function handleWebhookEvent(payload: {
  event?: string;
  data?: Partial<VerifiedTransaction> & Partial<ProviderTransfer> & { id?: number; status?: string };
}) {
  const eventType = payload.event ?? "unknown";
  const data = payload.data ?? {};
  const eventKey = `${eventType}:${data.id ?? data.tx_ref ?? data.reference ?? "?"}:${data.status ?? "?"}`;
  const [row] = await db
    .insert(webhookEvents)
    .values({ provider: "flutterwave", eventKey, eventType, payload: payload as object })
    .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.eventKey] })
    .returning();
  if (!row) return { outcome: "duplicate" as const };

  try {
    if (eventType === "transfer.completed") {
      const outcome = await applyTransferEvent(payload.data as Partial<ProviderTransfer> | undefined);
      await db.update(webhookEvents).set({ processedAt: new Date(), outcome }).where(eq(webhookEvents.id, row.id));
      return { outcome };
    }
    if (eventType !== "charge.completed" || !data.tx_ref) {
      await db.update(webhookEvents).set({ processedAt: new Date(), outcome: "ignored" }).where(eq(webhookEvents.id, row.id));
      return { outcome: "ignored" as const };
    }
    const known = await db.query.payments.findFirst({ where: eq(payments.reference, data.tx_ref) });
    if (!known) {
      await db.update(webhookEvents).set({ processedAt: new Date(), outcome: "unknown_reference" }).where(eq(webhookEvents.id, row.id));
      return { outcome: "unknown_reference" as const };
    }
    // Never trust the webhook body for value: re-verify with the provider.
    const verified = data.id ? await verifyTransaction(data.id) : await verifyByReference(data.tx_ref);
    const applied = await applyVerification(verified);
    await db.update(webhookEvents).set({ processedAt: new Date(), outcome: applied.status }).where(eq(webhookEvents.id, row.id));
    return { outcome: applied.status };
  } catch (e) {
    await db
      .update(webhookEvents)
      .set({ processedAt: new Date(), outcome: "error", error: e instanceof Error ? e.message : String(e) })
      .where(eq(webhookEvents.id, row.id));
    throw e;
  }
}

/**
 * Flutterwave sends BOTH payout outcomes as `transfer.completed`, distinguished only by
 * `data.status`. As with charges, the body is not trusted: the transfer is read back from
 * the provider and that result decides. `markPayoutCompleted` / `markPayoutFailed` are
 * themselves idempotent and lock the payout row, so a replayed or out-of-order delivery
 * cannot double-complete a payout or double-reverse its ledger entry.
 */
export async function applyTransferEvent(data: Partial<ProviderTransfer> | undefined) {
  const reference = data?.reference;
  if (!reference) return "ignored";

  const payout = await db.query.payouts.findFirst({ where: eq(payouts.reference, reference) });
  if (!payout) return "unknown_reference";
  if (payout.status === "completed" || payout.status === "failed") return `already_${payout.status}`;

  let transfer: ProviderTransfer;
  try {
    transfer = data.id ? await fetchTransfer(data.id) : ({ ...data, reference } as ProviderTransfer);
  } catch (e) {
    // Could not re-read it: leave the payout alone for finance rather than acting on the body.
    console.warn("transfer re-verification failed", reference, e instanceof Error ? e.message : e);
    return "verification_failed";
  }

  const status = String(transfer.status ?? "").toUpperCase();
  if (status === "SUCCESSFUL") {
    await markPayoutCompleted(null, payout.id, transfer);
    return "payout_completed";
  }
  if (status === "FAILED") {
    await markPayoutFailed(null, payout.id, transfer.complete_message?.trim() || "The bank transfer failed at the provider.", transfer);
    return "payout_failed";
  }
  // NEW / PENDING: nothing has settled yet; a later delivery will carry the outcome.
  return `pending_${status.toLowerCase() || "unknown"}`;
}

const isClosed = (s: (typeof payments.$inferSelect)["status"]) => s === "cancelled" || s === "failed";

/**
 * Every 15 minutes: ask Flutterwave about checkouts that were opened and never reported back.
 * This is what confirms a purchase when the buyer closed the page and no webhook came.
 */
export async function reconcileOpenPayments(limit = 20) {
  if (!flutterwaveConfigured()) return { checked: 0, settled: 0 };
  const rows = await db.select({ reference: payments.reference }).from(payments).where(and(inArray(payments.status, ["initiated"]), sql`${payments.checkoutUrl} is not null and ${payments.createdAt} between now() - interval '26 hours' and now() - interval '3 minutes'`)).orderBy(payments.updatedAt).limit(limit);
  let settled = 0;
  for (const r of rows) {
    const p = await reconcileByReference(r.reference);
    if (p.status !== "initiated") settled++;
    else await db.update(payments).set({ updatedAt: new Date() }).where(eq(payments.id, p.id)); // the next run starts with others
  }
  return { checked: rows.length, settled };
}

/** Expire stale `initiated` payments (cron). Bookings on hold are released by the bookings cron. */
export async function expireStalePayments(olderThanMinutes = 60) {
  const res = await db
    .update(payments)
    .set({ status: "cancelled", failureReason: "Checkout expired", updatedAt: new Date() })
    .where(sql`${payments.status} = 'initiated' and ${payments.createdAt} < now() - make_interval(mins => ${olderThanMinutes})`)
    .returning({ id: payments.id });
  return res.length;
}
