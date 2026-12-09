"use client";
// Banner above the chat list: chats whose 24-hour WhatsApp window closes soon, with a countdown.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { WindowAlert } from "@/app/api/alerts/route";

export function timeLeft(closesAt: string, now: number): string {
  const m = Math.max(0, Math.round((new Date(closesAt).getTime() - now) / 60_000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export function WindowAlertBanner() {
  const [items, setItems] = useState<WindowAlert[]>([]);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const load = () =>
      fetch("/api/alerts", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items: WindowAlert[] }) => setItems(d.items))
        .catch(() => {});
    load();
    const poll = setInterval(load, 60_000);
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  const live = items.filter((i) => new Date(i.closesAt).getTime() > now);
  if (live.length === 0) return null;
  return (
    <div className="mx-3 mb-2 rounded-lg bg-amber-50 text-sm text-amber-800" data-testid="window-alert">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span aria-hidden="true">⚠️</span>
        <span className="flex-1">
          <b>{live.length}</b> chat{live.length === 1 ? "" : "s"} passing 24 hours without a reply. Check or transfer them.
        </span>
        <span className="text-xs">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <ul className="border-t border-amber-200 px-1 py-1">
          {live.map((i) => (
            <li key={i.id}>
              <Link href={`/chats/${i.id}`} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-amber-100">
                <span className="truncate">{i.name} <span className="text-xs opacity-75">· {i.brand}</span></span>
                <span className="shrink-0 font-semibold">⏳ {timeLeft(i.closesAt, now)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
