"use client";
// Online / Offline next to each agent, refreshed every 20 seconds without touching the forms on the page.
import { createContext, useContext, useEffect, useState } from "react";

const OnlineIds = createContext<string[]>([]);

export function OnlineProvider({ initial, children }: { initial: string[]; children: React.ReactNode }) {
  const [ids, setIds] = useState(initial);
  useEffect(() => {
    const load = async () => {
      const res = await fetch("/api/online", { cache: "no-store" }).catch(() => null);
      if (res?.ok) setIds(((await res.json()) as { ids: string[] }).ids);
    };
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, []);
  return <OnlineIds.Provider value={ids}>{children}</OnlineIds.Provider>;
}

export function OnlineBadge({ userId }: { userId: string }) {
  const online = useContext(OnlineIds).includes(userId);
  return (
    <span className="flex items-center gap-1.5 text-xs text-ink-2" data-testid="online-badge">
      <span className={`h-2 w-2 rounded-full ${online ? "bg-wa" : "bg-[#6a7175]"}`} aria-hidden />
      {online ? "Online" : "Offline"}
    </span>
  );
}
