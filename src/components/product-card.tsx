import Link from "next/link";
import { cn, StarRating } from "@/components/ui";
import { formatNgn } from "@/lib/money";
import type { ProductCard as Card } from "@/server/products";
import { levelLabel } from "@/server/reference";

/** A cover picture, or a drawn one in the brand colours when the seller has not added any. */
export function Cover({ p, className }: { p: { coverAssetId: string | null; title: string; category: string; origin: "tutor" | "original" }; className?: string }) {
  if (p.coverAssetId)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/media/${p.coverAssetId}`} alt="" loading="lazy" className={cn("h-full w-full object-cover", className)} />;
  return (
    <span className={cn("flex h-full w-full flex-col justify-between p-4 text-left text-white", p.origin === "original" ? "bg-gradient-to-br from-[#013a7a] to-[#024ea2]" : "bg-gradient-to-br from-[#01807d] to-[#01a09c]", className)} aria-hidden="true">
      <span className="text-[11px] font-semibold opacity-90">{p.category}</span>
      <span className="line-clamp-4 text-base font-bold leading-snug">{p.title}</span>
      <span className="h-1 w-10 rounded-full bg-white/60" />
    </span>
  );
}

export const priceLabel = (p: string) => (Number(p) === 0 ? "Free" : formatNgn(p));
export const OriginalMark = ({ className }: { className?: string }) => <span className={cn("inline-flex items-center rounded-full bg-[#013a7a] px-2.5 py-1 text-xs font-semibold text-white", className)}>TutorLink Original</span>;

export function ProductTile({ p }: { p: Card }) {
  return (
    <Link href={`/materials/${p.id}`} className="tl-card group flex flex-col overflow-hidden transition-transform hover:-translate-y-0.5">
      <span className="relative block aspect-[4/3] w-full overflow-hidden bg-ink-50">
        <Cover p={p} />
        {p.origin === "original" && <OriginalMark className="absolute left-2 top-2 shadow-sm" />}
        {p.delivery === "physical" && <span className="absolute bottom-2 left-2 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#1c2b3a] shadow-sm">{p.stock ? "Printed" : "Printed, sold out"}</span>}
      </span>
      <span className="flex flex-1 flex-col p-4">
        <span className="line-clamp-2 font-semibold text-ink-900 group-hover:text-brand-600">{p.title}</span>
        <span className="mt-1 text-xs text-ink-500">{[p.category, p.subject, p.exam, p.level && levelLabel(p.level)].filter(Boolean).join(" · ")}</span>
        <span className="mt-1 text-xs text-ink-600">{p.origin === "original" ? "By TutorLink-NG" : `By ${p.seller}`}</span>
        <span className="mt-auto flex items-end justify-between gap-2 pt-3">
          <span className="text-lg font-bold text-ink-900">{priceLabel(p.priceNgn)}</span>
          {p.rating && <StarRating value={Number(p.rating)} count={p.ratings} />}
        </span>
      </span>
    </Link>
  );
}
