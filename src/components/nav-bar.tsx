"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { activeHref } from "@/lib/nav-active";
import type { NavEntry, NavGroup } from "@/lib/navigation";
import { Chevron, NavIcon } from "./nav-icon";
import { SignOutButton } from "./sign-out";
import { Avatar, cn } from "./ui";

const links = (panel: HTMLElement | null) => [...(panel?.querySelectorAll<HTMLElement>("a, button, [role=radio]") ?? [])];

/**
 * One dropdown. Opens on a click or tap, never on hover alone. Closes on a second click, Escape,
 * a click elsewhere, choosing a page, or when focus moves out of it.
 */
function Dropdown({ label, trigger, active, wide, align = "left", children }: { label: string; trigger: (open: boolean) => ReactNode; active?: boolean; wide?: boolean; align?: "left" | "right"; children: (close: () => void) => ReactNode }) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => setOpenPath(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      // The sign-out question sits outside this panel but belongs to it.
      if (!root.current?.contains(e.target as Node) && !(e.target as Element).closest?.("dialog")) setOpenPath(null);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open && !(e.target as Element).closest("dialog")) {
      close();
      button.current?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if (!open && e.target === button.current) {
      e.preventDefault();
      setOpenPath(pathname);
      requestAnimationFrame(() => links(panel.current)[0]?.focus());
      return;
    }
    const all = links(panel.current);
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (!open || !all.length) return;
    e.preventDefault();
    all[(at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };

  return (
    <div ref={root} className={wide ? undefined : "relative"} onKeyDown={onKey}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        onClick={() => setOpenPath(open ? null : pathname)}
        className={cn("flex min-h-11 items-center gap-1 rounded-[var(--radius-md)] px-2 text-sm font-medium transition-colors xl:px-3", active ? "bg-brand-50 text-brand-700" : open ? "bg-ink-100 text-ink-900" : "text-ink-600 hover:bg-ink-100 hover:text-ink-900")}
      >
        {trigger(open)}
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          className={cn(
            "animate-pop absolute top-full z-50 mt-1 max-h-[calc(100dvh-5.5rem)] overflow-y-auto rounded-[var(--radius-lg)] border border-ink-100 bg-surface p-2 shadow-[var(--shadow-pop)]",
            wide ? "inset-x-4 sm:inset-x-6" : cn("w-72", align === "right" ? "right-0" : "left-0"),
          )}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

function Entry({ item, current, onNavigate }: { item: NavEntry; current: string | null; onNavigate: () => void }) {
  const here = item.href === current;
  return (
    <li>
      <Link
        href={item.href}
        prefetch={false}
        onClick={onNavigate}
        aria-current={here ? "page" : undefined}
        className={cn("flex min-h-11 items-center gap-3 rounded-[var(--radius-md)] px-3 text-sm", here ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-700 hover:bg-ink-100 hover:text-ink-900")}
      >
        <NavIcon name={item.icon} className={here ? undefined : "text-ink-500"} />
        {item.label}
      </Link>
    </li>
  );
}

function Panel({ group, current, close }: { group: NavGroup; current: string | null; close: () => void }) {
  const sections = [...new Set(group.items.map((i) => i.section))];
  if (sections.length < 2) {
    return (
      <ul>
        {group.items.map((i) => (
          <Entry key={i.href} item={i} current={current} onNavigate={close} />
        ))}
      </ul>
    );
  }
  return (
    <div className="gap-4 p-2 [column-width:15rem]">
      {sections.map((s) => (
        <div key={s} className="mb-3 break-inside-avoid">
          <p className="px-3 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-ink-500">{s}</p>
          <ul>
            {group.items
              .filter((i) => i.section === s)
              .map((i) => (
                <Entry key={i.href} item={i} current={current} onNavigate={close} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The bar on wide screens: one entry per group, everything else inside its dropdown. */
export function NavBar({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname();
  const current = activeHref(pathname, groups.flatMap((g) => g.items));
  const main = groups.filter((g) => g.key !== "account");
  return (
    <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex">
      {main.map((g) => {
        // The admin dashboard is listed twice; the workspace it belongs to is the one to light up.
        const active = g.items.some((i) => i.href === current) && !(g.key === "dashboard" && current?.startsWith("/admin"));
        if (g.items.length === 1) {
          const i = g.items[0];
          return (
            <Link key={g.key} href={i.href} aria-current={i.href === current ? "page" : undefined} className={cn("flex min-h-11 items-center rounded-[var(--radius-md)] px-2 text-sm font-medium xl:px-3", active ? "bg-brand-50 text-brand-700" : "text-ink-600 hover:bg-ink-100 hover:text-ink-900")}>
              {g.label}
            </Link>
          );
        }
        return (
          <Dropdown
            key={g.key}
            label={g.label}
            active={active}
            wide={new Set(g.items.map((i) => i.section)).size > 1}
            trigger={(open) => (
              <>
                {g.key === "admin" ? "Admin" : g.label}
                <Chevron open={open} size={16} />
              </>
            )}
          >
            {(close) => <Panel group={g} current={current} close={close} />}
          </Dropdown>
        );
      })}
    </nav>
  );
}

/** The person's own menu on wide screens, with Sign out always at the end. */
export function AccountMenu({ user, items, theme }: { user: { name: string; email: string; avatarUrl: string | null; roles: string }; items: NavEntry[]; theme: ReactNode }) {
  const pathname = usePathname();
  const current = activeHref(pathname, items);
  return (
    <div className="hidden lg:block">
      <Dropdown
        label={`Your account, ${user.name}`}
        align="right"
        active={current !== null}
        trigger={(open) => (
          <>
            <Avatar name={user.name} src={user.avatarUrl} size={32} />
            <span className="hidden max-w-[110px] truncate xl:inline">{user.name}</span>
            <Chevron open={open} size={16} />
          </>
        )}
      >
        {(close) => (
          <>
            <div className="border-b border-ink-100 px-3 pb-3 pt-2">
              <p className="truncate font-semibold text-ink-900">{user.name}</p>
              <p className="truncate text-xs text-ink-500">{user.email}</p>
              <p className="text-xs font-medium text-teal-600">{user.roles}</p>
            </div>
            <ul className="py-2">
              {items.map((i) => (
                <Entry key={i.href} item={i} current={current} onNavigate={close} />
              ))}
            </ul>
            <div className="flex justify-center border-t border-ink-100 py-3">{theme}</div>
            <SignOutButton className="flex min-h-11 w-full items-center gap-3 rounded-[var(--radius-md)] px-3 text-sm font-semibold text-danger-600 hover:bg-danger-100">
              <NavIcon name="exit" />
              Sign out
            </SignOutButton>
          </>
        )}
      </Dropdown>
    </div>
  );
}

/** The list beside a workspace on wide screens. Phones and tablets use the drawer instead. */
export function SideNav({ groups, title }: { groups: NavGroup[]; title: string }) {
  const pathname = usePathname();
  const current = activeHref(pathname, groups.flatMap((g) => g.items));
  return (
    <aside className="hidden lg:block lg:w-60 lg:shrink-0" aria-label={`${title} navigation`}>
      <nav className="space-y-5">
        {groups.map((g) =>
          [...new Set(g.items.map((i) => i.section))].map((s) => (
            <div key={g.key + s}>
              <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-ink-500">{s ?? g.label}</p>
              <ul>
                {g.items
                  .filter((i) => i.section === s)
                  .map((i) => (
                    <Entry key={i.href} item={i} current={current} onNavigate={() => undefined} />
                  ))}
              </ul>
            </div>
          )),
        )}
      </nav>
    </aside>
  );
}
