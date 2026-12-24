"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { activeHref } from "@/lib/nav-active";
import type { NavGroup } from "@/lib/navigation";
import { Chevron, NavIcon } from "./nav-icon";
import { Avatar, buttonClass, cn } from "./ui";

export type DrawerUser = { name: string; email: string; avatarUrl: string | null; roles: string };

const CLOSE_MS = 200;

/**
 * The menu for phones and tablets. A native modal dialog, put directly under <body>: the header is
 * blurred, and a blurred parent traps anything "fixed" inside itself, which is what once left this
 * menu with no height. The browser supplies the focus trap, Escape and the inert page behind.
 */
export function NavDrawer({ groups, user, footer, className }: { groups: NavGroup[]; user: DrawerUser | null; footer: ReactNode; className?: string }) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const open = openPath === pathname; // a new page always starts with the menu closed
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const close = useCallback(() => {
    setClosing(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      dialog.current?.close();
      setOpenPath(null);
      setClosing(false);
      trigger.current?.focus({ preventScroll: true });
    }, CLOSE_MS);
  }, []);

  useEffect(() => {
    if (!open) return;
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, [open]);

  const all = groups.flatMap((g) => g.items);
  const current = activeHref(pathname, all);
  // Opens on the group that holds this page; the last one wins, so an admin page opens Administration.
  const opened = (groups.filter((g) => g.items.some((i) => i.href === current)).at(-1) ?? groups[0])?.key;

  return (
    <div className={className}>
      <button
        ref={trigger}
        type="button"
        onClick={() => {
          clearTimeout(timer.current);
          setClosing(false);
          setOpenPath(pathname);
        }}
        className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-md)] text-ink-700 hover:bg-ink-100"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="site-menu"
        aria-label="Open menu"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            id="site-menu"
            aria-label="Menu"
            className="tl-drawer"
            data-closing={closing || undefined}
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
            onClose={() => setOpenPath(null)}
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            <div className="flex h-full flex-col">
              <div className="flex items-center gap-3 border-b border-ink-100 px-4 py-3">
                {user ? (
                  <>
                    <Avatar name={user.name} src={user.avatarUrl} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-ink-900">{user.name}</p>
                      <p className="truncate text-xs text-ink-500">{user.email}</p>
                      <p className="truncate text-xs font-medium text-teal-600">{user.roles}</p>
                    </div>
                  </>
                ) : (
                  <p className="flex-1 font-semibold text-ink-900">Menu</p>
                )}
                <button type="button" onClick={close} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-ink-700 hover:bg-ink-100" aria-label="Close menu">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-3" aria-label="Menu">
                {groups.map((g) => (
                  <Group key={g.key} group={g} current={current} startOpen={g.key === opened} onNavigate={close} />
                ))}
              </nav>
              <div className="border-t border-ink-100 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">{footer}</div>
            </div>
          </dialog>,
          document.body,
        )}
    </div>
  );
}

function Group({ group, current, startOpen, onNavigate }: { group: NavGroup; current: string | null; startOpen: boolean; onNavigate: () => void }) {
  const [expanded, setExpanded] = useState(startOpen);
  const here = group.items.some((i) => i.href === current);
  const id = `menu-${group.key}`;
  return (
    <div className="border-b border-ink-100 py-1 last:border-0">
      <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} aria-controls={id} className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-md)] px-3 text-left text-[15px] font-semibold text-ink-900 hover:bg-ink-100">
        <NavIcon name={group.icon} className={here ? "text-brand-600" : "text-ink-500"} />
        <span className="flex-1">{group.label}</span>
        <Chevron open={expanded} />
      </button>
      <ul id={id} hidden={!expanded} className="pb-2">
        {group.items.map((i, n) => (
          <li key={i.href}>
            {i.section && i.section !== group.items[n - 1]?.section && <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-500">{i.section}</p>}
            <Link
              href={i.href}
              prefetch={false}
              onClick={onNavigate}
              aria-current={i.href === current ? "page" : undefined}
              className={cn("flex min-h-11 items-center gap-3 rounded-[var(--radius-md)] py-2 pl-5 pr-3 text-[15px]", i.href === current ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-700 hover:bg-ink-100 hover:text-ink-900")}
            >
              <NavIcon name={i.icon} size={18} className={i.href === current ? undefined : "text-ink-500"} />
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DrawerSignIn() {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Link href="/login" className={buttonClass("outline", "md")}>
        Sign in
      </Link>
      <Link href="/register" className={buttonClass("primary", "md")}>
        Create account
      </Link>
    </div>
  );
}
