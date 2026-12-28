"use client";
import { useState, useTransition } from "react";
import { setQueueOn } from "../actions";

/** The queue on/off switch. Saves as soon as it is clicked. */
export function QueueSwitch({ on, batchSize }: { on: boolean; batchSize: number }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const flip = () =>
    start(async () => {
      setError("");
      try {
        await setQueueOn(!on);
      } catch {
        setError("Could not save. Please try again.");
      }
    });
  return (
    <div className="mb-4 rounded-xl border border-line p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Queue"
          disabled={pending}
          onClick={flip}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wa/70 disabled:opacity-60 ${on ? "bg-wa" : "bg-[#6a7175]"}`}
        >
          <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
        </button>
        <span className="font-medium">{pending ? "Saving…" : on ? "Queue is on" : "Queue is off"}</span>
      </div>
      <p className="mt-2 text-sm text-ink-2">
        {on
          ? `New leads wait in the pool. Agents take up to ${batchSize} at a time.`
          : `Each new lead goes straight to an agent who is online, one by one in turn, with no limit. Leads that came in while nobody was online are shared out up to ${batchSize} open per agent.`}
      </p>
      {error && <p className="mt-1 text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}
