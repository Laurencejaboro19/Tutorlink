import { ActionForm } from "@/components/action-form";
import { Badge, Card, CardHeader, Input } from "@/components/ui";
import { formatDate } from "@/lib/time";
import type { listToSend } from "@/server/deliveries";
import { markSentAction } from "@/server/product-actions";

/** Printed orders that still have to go out or are on their way, with the address. */
export function ToSend({ rows }: { rows: Awaited<ReturnType<typeof listToSend>> }) {
  if (!rows.length) return null;
  const n = rows.filter((r) => r.d.status === "to_send").length;
  return (
    <Card className="mb-6">
      <CardHeader title={n ? `${n} ${n === 1 ? "order" : "orders"} to send` : "On their way"} description="Use these addresses for sending the order and nothing else." />
      <ul className="divide-y divide-ink-100">
        {rows.map(({ o, d, issue }) => (
          <li key={o.id} className="grid gap-4 px-5 py-4 text-sm md:grid-cols-2">
            <div className="min-w-0">
              <p className="font-medium text-ink-900">{o.quantity} × {o.titleAtSale}</p>
              <p className="text-xs text-ink-500">{o.reference} · paid {formatDate(o.paidAt!)}</p>
              <address className="mt-2 not-italic text-ink-800"><strong>{d.name}</strong>, {d.phone}<br /><span className="break-words">{d.address}</span><br />{d.state}{d.note && <><br /><span className="text-ink-600">{d.note}</span></>}</address>
              <p className="mt-2 flex flex-wrap gap-2">{d.status === "sent" ? <Badge tone="brand">Sent {formatDate(d.sentAt!)}</Badge> : d.lateToldAt ? <Badge tone="danger">Late</Badge> : <Badge tone="warning">To send</Badge>}{issue && <Badge tone="danger">{issue === "refunding" ? "Being refunded, do not send" : "Buyer reported a problem"}</Badge>}</p>
            </div>
            {issue !== "refunding" && (
              <ActionForm action={markSentAction} submitLabel={d.status === "sent" ? "Update" : "Mark as sent"} submitVariant={d.status === "sent" ? "outline" : "primary"} className="space-y-2">
                <input type="hidden" name="orderId" value={o.id} />
                <label className="tl-label" htmlFor={`c-${o.id}`}>Courier and tracking number</label>
                <Input id={`c-${o.id}`} name="courier" maxLength={200} defaultValue={d.courier} placeholder="GIG Logistics, 1234567890" />
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
