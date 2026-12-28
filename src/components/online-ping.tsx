"use client";
// Tells the server once a minute that this person has the CRM open.
import { useEffect } from "react";

export function OnlinePing() {
  useEffect(() => {
    const ping = () => void fetch("/api/online", { method: "POST" }).catch(() => {});
    const onVisible = () => { if (document.visibilityState === "visible") ping(); };
    ping();
    const t = setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
