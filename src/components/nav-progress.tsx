"use client";
// Instant feedback when a link is clicked: a green bar runs along the top of the screen and the
// clicked chat / menu item is highlighted straight away, until the new page has loaded.
// Without this a page that takes a moment to load looks as if the click didn't work.

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

let pendingHref: string | null = null;
const listeners = new Set<() => void>();
const setPending = (href: string | null) => {
  if (href === pendingHref) return;
  pendingHref = href;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The path the user just clicked (until it has loaded), e.g. "/chats/abc". */
export function usePendingHref() {
  return useSyncExternalStore(subscribe, () => pendingHref, () => null);
}

export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams().toString();
  const pending = usePendingHref();

  // The new page is showing: stop the bar
  useEffect(() => setPending(null), [path, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      // Runs in the capture phase, before Next's <Link> handles (and "prevents") the click
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setPending(url.pathname);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Safety net: never leave the bar running (e.g. a navigation that was cancelled)
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setPending(null), 15_000);
    return () => clearTimeout(t);
  }, [pending]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] overflow-hidden transition-opacity duration-300 ${pending ? "opacity-100" : "opacity-0"}`}
    >
      {pending && <div className="nav-progress-bar h-full bg-wa shadow-[0_0_10px_rgb(0_168_132/0.8)]" />}
    </div>
  );
}
