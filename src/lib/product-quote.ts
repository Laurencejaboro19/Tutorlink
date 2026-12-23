import { fromKobo, minNgn, percentOf, subNgn, toKobo, type Ngn } from "./money";

/** The price of an order. The buy form shows it and the server works it out again with its own figures. */
export function quoteOrder(d: { priceNgn: Ngn; quantity?: number; deliveryFeeNgn?: Ngn; balance: Ngn; pct: number }) {
  const items = fromKobo(toKobo(d.priceNgn) * BigInt(d.quantity ?? 1));
  const delivery = d.deliveryFeeNgn ?? "0.00";
  const gross = fromKobo(toKobo(items) + toKobo(delivery));
  let credit = toKobo(d.balance) > 0n ? minNgn(d.balance, percentOf(items, Math.max(0, Math.min(100, d.pct)))) : "0.00";
  // The card company refuses charges of a few naira, so credits never leave less than ₦100 to pay.
  const left = toKobo(gross) - toKobo(credit);
  if (left > 0n && left < 10_000n) credit = toKobo(gross) > 10_000n ? fromKobo(toKobo(gross) - 10_000n) : "0.00";
  return { items, delivery, gross, credit, due: subNgn(gross, credit) };
}
