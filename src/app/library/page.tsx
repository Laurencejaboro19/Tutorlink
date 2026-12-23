import Link from "next/link";
import { Cover, OriginalMark } from "@/components/product-card";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { DELIVERY_LABEL } from "@/server/deliveries";
import { listLibrary } from "@/server/product-orders";

export const metadata = { title: "My Library" };
export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  const user = await requireUser();
  const items = await listLibrary(user.id);
  return (
    <>
      <PageHeader title="My Library" description="Everything you bought. It stays here, even if the seller stops selling. Printed orders show how far they are." action={<ButtonLink href="/materials" variant="outline" size="sm">Find materials</ButtonLink>} />
      {items.length === 0 ? (
        <EmptyState title="Your library is empty" description="Past questions, notes and lessons you buy will be here." action={<ButtonLink href="/materials">Find materials</ButtonLink>} />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {items.map(({ o, p, delivery }) => (
            <li key={o.id}>
              <Link href={`/library/${o.id}`} className="tl-card flex gap-4 overflow-hidden p-3 hover:border-brand-200">
                <span className="h-28 w-20 shrink-0 overflow-hidden rounded-[var(--radius-md)] [&_span]:!text-[10px]"><Cover p={{ ...p, origin: o.origin }} className="!p-2" /></span>
                <span className="min-w-0 flex-1">
                  {o.origin === "original" && <OriginalMark className="mb-1" />}
                  <span className="line-clamp-2 block font-semibold text-ink-900">{p.title}</span>
                  <span className="mt-1 block text-xs text-ink-500">{[p.category, p.length].filter(Boolean).join(" · ")}</span>
                  <span className="mt-1 block text-xs text-ink-500">Bought {formatDate(o.paidAt!)}</span>
                  <span className="mt-2 block">{delivery ? <Badge tone={delivery === "arrived" ? "success" : "brand"}>{delivery === "to_send" ? "Waiting to be sent" : DELIVERY_LABEL[delivery]}</Badge> : p.status === "removed" ? <Badge tone="danger">No longer available</Badge> : p.liveVersion > o.versionAtSale ? <Badge tone="brand">Updated</Badge> : null}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
