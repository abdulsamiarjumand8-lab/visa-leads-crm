"use client";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatListItem } from "@/lib/leads/chat-list";
import { FilterIcon, SearchIcon, Ticks } from "@/components/icons";
import { avatarColor } from "@/lib/avatar";
import { countryOfNumber } from "@/lib/phone-country";
import { usePendingHref } from "@/components/nav-progress";
import { CHANNEL_LABEL, STATUS_COLOR, STATUS_LABEL } from "@/lib/labels";
import { QueuePanel } from "./queue-panel";
import { timeLeft, WindowAlertBanner } from "./window-alert";

const CHANNEL_GROUPS: Record<string, string> = {
  fb: "Facebook page",
  ig: "Instagram",
  ad: "WhatsApp ad",
  direct: "WhatsApp direct",
};
const FILTER_KEYS = ["brand", "channel", "status", "agent"] as const;
const POLL_MS = 5000;

function shortTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const tz = "Asia/Karachi";
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(x);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (day(d) === day(today)) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  }
  if (day(d) === day(yesterday)) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short" }).format(d);
}

const initials = (n: string) =>
  n.startsWith("+") ? "#" : n.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

export function ChatList({
  brands,
  agents,
  isAdmin,
  initial,
}: {
  brands: { id: string; name: string }[];
  agents: { id: string; name: string }[];
  isAdmin: boolean;
  /** First page without filters, rendered on the server */
  initial?: { items: ChatListItem[]; total: number };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { id: openId } = useParams<{ id?: string }>();
  const pendingHref = usePendingHref();
  // The server's first page is only valid when no search or filter is in the address
  const useInitial = !!initial && params.toString() === "";
  const [items, setItems] = useState<ChatListItem[]>(useInitial ? initial.items : []);
  const [total, setTotal] = useState(useInitial ? initial.total : 0);
  const [loaded, setLoaded] = useState(useInitial);
  const [error, setError] = useState(false);
  const [pages, setPages] = useState(1);
  const [q, setQ] = useState(params.get("q") ?? "");
  const activeFilters = FILTER_KEYS.filter((k) => params.get(k)).length;
  const [showFilters, setShowFilters] = useState(activeFilters > 0);
  // Agents start on their queue; admins only have the full chat list.
  const [view, setView] = useState<"queue" | "all">(isAdmin ? "all" : "queue");

  const qs = params.toString();
  // New search or filter: clear the old results so they aren't mistaken for the new ones.
  const shownQs = useRef(qs);
  useEffect(() => {
    if (shownQs.current === qs) return; // first render: keep the server's list
    shownQs.current = qs;
    setLoaded(false);
    setItems([]);
    setTotal(0);
  }, [qs]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/chats?${qs}${qs ? "&" : ""}pages=${pages}`, { cache: "no-store" });
      if (res.status === 401) return router.push("/login");
      const data = (await res.json()) as { items: ChatListItem[]; total: number };
      setItems(data.items);
      setTotal(data.total);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoaded(true);
    }
  }, [qs, pages, router]);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // Search as you type (short delay so we don't query on every key)
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q) setParam("q", q);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // The newest search/filters asked for. The address only changes once the new list has loaded,
  // so two quick changes in a row (e.g. "Clear filters" then a status) build on this instead of
  // on the old address, and don't undo each other.
  const wantedQs = useRef(qs);
  useEffect(() => {
    wantedQs.current = qs;
  }, [qs]);
  const currentParams = () => new URLSearchParams(wantedQs.current);

  function setParam(key: string, value: string) {
    const next = currentParams();
    if (value) next.set(key, value);
    else next.delete(key);
    setPages(1);
    wantedQs.current = next.toString();
    router.replace(`${pathname}${next.toString() ? `?${next}` : ""}`, { scroll: false });
  }

  function clearFilters() {
    const next = currentParams();
    FILTER_KEYS.forEach((k) => next.delete(k));
    wantedQs.current = next.toString();
    router.replace(`${pathname}${next.toString() ? `?${next}` : ""}`, { scroll: false });
  }

  const link = (id: string) => `/chats/${id}${qs ? `?${qs}` : ""}`;

  return (
    <aside
      className={`${openId ? "hidden md:flex" : "flex"} w-full flex-col border-r border-line bg-panel md:w-[24rem] md:shrink-0 xl:w-[26rem]`}
      aria-label="Chats"
    >
      <div className="flex items-center justify-between bg-panel px-4 pb-1 pt-3">
        <h1 className="text-xl font-semibold text-ink">Chats</h1>
      </div>
      <WindowAlertBanner />
      {!isAdmin && (
        <div className="flex gap-2 px-3 py-2 text-sm" role="tablist">
          {(["queue", "all"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`rounded-full px-3 py-1 ${view === v ? "bg-emerald-100 font-medium text-emerald-700" : "bg-panel-2 text-ink-2 hover:bg-panel-3"}`}
            >
              {v === "queue" ? "My queue" : "All chats"}
            </button>
          ))}
        </div>
      )}
      {view === "queue" ? (
        <QueuePanel />
      ) : (
      <>
      <div className="space-y-2 px-3 pb-2 pt-1">
        <div className="flex gap-2">
          <label className="relative block flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-2" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or number"
              className="input rounded-lg bg-panel-2 pl-10"
              aria-label="Search chats"
            />
          </label>
          <button
            type="button"
            className={`icon-btn relative ${activeFilters || showFilters ? "bg-emerald-100 text-emerald-700" : ""}`}
            onClick={() => setShowFilters((s) => !s)}
            aria-expanded={showFilters}
            aria-label={`Filters${activeFilters ? ` (${activeFilters})` : ""}`}
            title="Filters: brand, page, status, agent"
          >
            <FilterIcon />
            {activeFilters > 0 && (
              <span className="absolute -right-0.5 -top-0.5 h-4 min-w-4 rounded-full bg-wa px-1 text-tiny font-bold leading-4 text-panel">{activeFilters}</span>
            )}
          </button>
        </div>
        {showFilters && (
          <div className="grid grid-cols-2 gap-2" data-testid="chat-filters">
            <select className="input" aria-label="Brand" value={params.get("brand") ?? ""} onChange={(e) => setParam("brand", e.target.value)}>
              <option value="">All brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <select className="input" aria-label="Page or channel" value={params.get("channel") ?? ""} onChange={(e) => setParam("channel", e.target.value)}>
              <option value="">All pages and channels</option>
              {Object.entries(CHANNEL_GROUPS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select className="input" aria-label="Status" value={params.get("status") ?? ""} onChange={(e) => setParam("status", e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            {isAdmin ? (
              <select className="input" aria-label="Agent" value={params.get("agent") ?? ""} onChange={(e) => setParam("agent", e.target.value)}>
                <option value="">All agents</option>
                <option value="none">Not taken yet</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            ) : (
              <span />
            )}
            <div className="col-span-2 flex items-center justify-between text-xs text-ink-2">
              <span>{total} chat{total === 1 ? "" : "s"}</span>
              <span className="flex gap-3">
                {activeFilters > 0 && (
                  <button type="button" className="text-wa hover:underline" onClick={clearFilters}>Clear filters</button>
                )}
                <a className="text-wa hover:underline" href={`/leads/export${qs ? `?${qs}` : ""}`}>Export CSV</a>
              </span>
            </div>
          </div>
        )}
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto" data-testid="chat-list">
        {!loaded && <li className="p-6 text-center text-sm text-ink-2">Loading chats…</li>}
        {loaded && error && items.length === 0 && (
          <li className="p-6 text-center text-sm text-red-600">Couldn&apos;t load chats. Retrying…</li>
        )}
        {loaded && !error && items.length === 0 && (
          <li className="p-6 text-center text-sm text-ink-2">No chats match. Try clearing the search or filters.</li>
        )}
        {items.map((c) => {
          // Highlight the clicked chat at once, before its page has loaded
          const open = pendingHref ? pendingHref === `/chats/${c.id}` : c.id === openId;
          const waiting = c.lastMessage?.direction === "INBOUND";
          return (
            <li key={c.id}>
              <Link
                href={link(c.id)}
                className={`flex gap-3 px-3 transition-colors duration-150 ${open ? "bg-panel-3" : "hover:bg-panel-2 active:bg-panel-3"}`}
                data-testid="chat-row"
              >
                <div
                  className="my-2.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
                  style={{ background: avatarColor(c.id) }}
                  aria-hidden="true"
                >
                  {initials(c.name)}
                </div>
                <div className="min-w-0 flex-1 border-b border-line py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className={`truncate text-base text-ink ${waiting ? "font-semibold" : "font-medium"}`} data-testid="chat-row-name">{c.name}</span>
                      {(() => {
                        const country = countryOfNumber(c.waNumber);
                        return country && (
                          <span className="shrink-0 text-sm" title={`Number from ${country.name}`} aria-label={country.name} data-testid="chat-row-country">
                            {country.flag}
                          </span>
                        );
                      })()}
                    </span>
                    <span className={`shrink-0 text-xs ${waiting ? "font-semibold text-wa" : "text-ink-2"}`}>
                      {c.windowClosesAt && (
                        <span className="mr-1.5 font-semibold text-amber-700" title="WhatsApp's 24-hour window closes soon" data-testid="chat-row-countdown">
                          ⏳ {timeLeft(c.windowClosesAt, Date.now())}
                        </span>
                      )}
                      {shortTime(c.lastMessageAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1 truncate text-sm text-ink-2">
                      {c.lastMessage ? (
                        <>
                          {c.lastMessage.direction === "OUTBOUND" && (c.lastMessage.byBot ? <span aria-label="Bot">🤖</span> : <Ticks status="SENT" />)}
                          <span className={`truncate ${waiting ? "font-medium text-ink" : ""}`}>{c.lastMessage.body}</span>
                        </>
                      ) : (
                        "No messages yet"
                      )}
                    </span>
                    {waiting && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-wa" aria-label="Waiting for reply" />}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_COLOR[c.status as keyof typeof STATUS_COLOR]}`} data-testid="chat-row-status">
                      {STATUS_LABEL[c.status as keyof typeof STATUS_LABEL]}
                    </span>
                    <span className="text-ink-2" data-testid="chat-row-brand">{c.brand}</span>
                    <span className="text-ink-2">· {CHANNEL_LABEL[c.sourceChannel as keyof typeof CHANNEL_LABEL]}</span>
                    {c.transferredTo && <span className="text-emerald-700" data-testid="chat-row-transferred">· ↗ {c.transferredTo}</span>}
                    {c.optedOut ? (
                      <span className="text-red-600">· opted out</span>
                    ) : c.transferredTo ? null : (
                      c.botPaused && <span className="text-amber-700">· ✋ needs a person</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs" data-testid="chat-row-presence">
                    {c.workingNow ? (
                      <span className="font-medium text-amber-700">👁 {c.workingNow} is working on this now</span>
                    ) : c.inQueueOf ? (
                      <span className="text-sky-700">In {c.inQueueOf}&apos;s queue</span>
                    ) : c.transferredTo && !c.agent ? (
                      <span className="text-ink-2">Auto transfer</span>
                    ) : c.agent ? (
                      <span className="text-ink-2">{c.agent}&apos;s lead</span>
                    ) : (
                      <span className="text-ink-2/70">Waiting, not taken yet</span>
                    )}
                  </div>
                </div>
              </Link>
            </li>
          );
        })}
        {items.length < total && (
          <li className="p-3 text-center">
            <button type="button" className="btn" onClick={() => setPages((p) => p + 1)}>Show more chats</button>
          </li>
        )}
      </ul>
      </>
      )}
    </aside>
  );
}
