import "server-only";

/** A from/to pair of Lagos days from the address, the last 30 days when missing. `to` is counted in full. */
export function reportRange(from?: string | null, to?: string | null) {
  const ok = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null);
  const day = (t: number) => new Date(t + 3_600_000).toISOString().slice(0, 10);
  const last = ok(to) ?? day(Date.now());
  const first = ok(from) ?? day(Date.parse(`${last}T00:00:00+01:00`) - 29 * 86_400_000);
  const [a, b] = first <= last ? [first, last] : [last, first];
  return { from: a, to: b, start: new Date(`${a}T00:00:00+01:00`), end: new Date(Date.parse(`${b}T00:00:00+01:00`) + 86_400_000) };
}
