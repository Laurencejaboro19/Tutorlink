import { NavIcon } from "./nav-icon";
import { cn } from "./ui";

const KINDS = {
  public: { icon: "users", label: "Public", style: "bg-teal-50 text-teal-700" },
  shared: { icon: "chat", label: "Shared", style: "bg-brand-50 text-brand-700" },
  private: { icon: "lock", label: "Private", style: "bg-ink-100 text-ink-600" },
} as const;

/** Says who can see a detail, right beside it. */
export function Visibility({ kind, label, className }: { kind: keyof typeof KINDS; label?: string; className?: string }) {
  const k = KINDS[kind];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", k.style, className)}>
      <NavIcon name={k.icon} size={13} />
      {label ?? k.label}
    </span>
  );
}
