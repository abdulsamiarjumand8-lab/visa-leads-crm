"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import type { QueueResponse } from "@/app/api/queue/route";
import { STATUS_COLOR, STATUS_LABEL } from "@/lib/labels";
import { usePendingHref } from "@/components/nav-progress";
import { getNextLeads, markQueueDone, setQueueMode } from "../lead-actions";

/** Fired after queue changes anywhere on the page (e.g. Done in the chat header) so the panel reloads at once. */
export const QUEUE_CHANGED = "queue-changed";

export function QueuePanel() {
  const router = useRouter();
  const { id: routeId } = useParams<{ id?: string }>();
  const pendingHref = usePendingHref();
  // The clicked lead is highlighted at once, before its page has loaded
  const openId = pendingHref?.startsWith("/chats/") ? pendingHref.slice(7) : routeId;
  const [data, setData] = useState<QueueResponse | null>(null);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();

  const load = useCallback(async () => {
    const res = await fetch("/api/queue", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setData((await res.json()) as QueueResponse);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    window.addEventListener(QUEUE_CHANGED, load);
    return () => {
      clearInterval(t);
      window.removeEventListener(QUEUE_CHANGED, load);
    };
  }, [load]);

  if (!data) return <p className="p-6 text-center text-sm text-slate-400">Loading your queue…</p>;

  const open = data.items.length;
  const size = Math.max(1, data.batchTotal);
  const doneInBatch = data.batchDone;
  const canPull = open === 0;

  const pull = () =>
    start(async () => {
      if (!canPull) {
        setMsg({ error: `Finish your current ${open} lead${open === 1 ? "" : "s"} first.` });
        return;
      }
      const r = await getNextLeads();
      await load(); // show the new leads first, then the message
      setMsg(r);
      router.refresh();
    });

  const switchMode = (auto: boolean) =>
    start(async () => {
      if (auto === data.auto) return;
      const r = await setQueueMode(auto);
      await load();
      setMsg(r);
      router.refresh();
    });

  const done = (leadId: string) =>
    start(async () => {
      const r = await markQueueDone(leadId);
      setMsg(r.error ? r : {});
      await load();
      router.refresh();
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="queue-panel">
      <div className="space-y-2 border-b border-slate-200 p-3">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-slate-800">My queue</span>
          <span className="text-slate-500" data-testid="queue-progress">
            {data.auto || open === 0 ? `${open ? `${open} open · ` : ""}${data.doneToday} done today` : `${doneInBatch} of ${size} done`}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-full bg-slate-100 p-1 text-xs font-medium" role="radiogroup" aria-label="Queue mode">
          {([false, true] as const).map((auto) => (
            <button
              key={String(auto)}
              type="button"
              role="radio"
              aria-checked={data.auto === auto}
              disabled={pending}
              onClick={() => switchMode(auto)}
              className={`rounded-full px-3 py-1.5 transition-colors ${data.auto === auto ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
              title={auto ? "A new lead comes in as soon as you set a status on one" : `Take ${data.batchSize} leads at a time and press Done on each`}
              data-testid={auto ? "queue-mode-auto" : "queue-mode-manual"}
            >
              {auto ? "Auto" : `Manual (${data.batchSize} at a time)`}
            </button>
          ))}
        </div>
        {!data.auto && open > 0 && (
          <div className="h-2 rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-2 rounded-full bg-emerald-500 transition-all" style={{ width: `${(doneInBatch / size) * 100}%` }} />
          </div>
        )}
        {data.auto ? (
          <p className="text-xs text-slate-500">
            Set a status on a lead (anything but New) and the next waiting lead comes in automatically. {data.waiting} waiting.
          </p>
        ) : (
          <>
            <button
              type="button"
              onClick={pull}
              disabled={pending}
              className={`w-full ${canPull ? "btn-primary" : "btn opacity-60"}`}
              data-testid="get-next"
            >
              {pending ? "Please wait…" : `Get next ${data.batchSize} leads`}
            </button>
            <p className="text-xs text-slate-500">
              {data.waiting} lead{data.waiting === 1 ? "" : "s"} waiting · finish all {canPull ? "" : "current "}leads to unlock the next batch
            </p>
          </>
        )}
        {msg.error && <p className="text-sm text-red-600" role="alert">{msg.error}</p>}
        {msg.ok && <p className="text-sm text-emerald-700" role="status">{msg.ok}</p>}
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {open === 0 && (
          <li className="p-6 text-center text-sm text-slate-400">
            {data.auto ? (
              "No waiting leads right now. New ones will appear here by themselves."
            ) : (
              <>Your queue is empty. Click <b>Get next {data.batchSize} leads</b> to start.</>
            )}
          </li>
        )}
        {data.items.map((i) => (
          <li
            key={i.leadId}
            className={`flex items-center gap-2 border-b border-slate-100 px-3 py-2.5 transition-colors duration-150 ${i.leadId === openId ? "bg-slate-100" : "hover:bg-panel-2"}`}
            data-testid="queue-item"
          >
            <Link href={`/chats/${i.leadId}`} className="min-w-0 flex-1">
              <div className="truncate font-medium text-slate-900">
                {i.needsPerson && <span title="Asked for a person">✋ </span>}
                {i.name}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_COLOR[i.status as keyof typeof STATUS_COLOR]}`}>
                  {STATUS_LABEL[i.status as keyof typeof STATUS_LABEL]}
                </span>
                <span className="truncate text-slate-500">{i.brand}</span>
              </div>
            </Link>
            {!data.auto && <button
              type="button"
              className="btn btn-sm"
              onClick={() => done(i.leadId)}
              disabled={pending}
              title={i.status === "NEW" ? "Change the status first, then press Done" : "Mark this lead as done"}
            >
              Done
            </button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
