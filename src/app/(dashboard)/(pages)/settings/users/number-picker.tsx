"use client";
// Dropdown on the Team page: tick which transfer numbers a person can use (several allowed).
import { useEffect, useRef, useState } from "react";

export type NumberOption = { id: string; display: string; label: string | null };

export function NumberPicker({
  options, selected, who, clearOnReset = false,
}: {
  options: NumberOption[];
  selected: string[];
  who: string;
  /** Untick everything when the form is emptied (the "Add a team member" form) */
  clearOnReset?: boolean;
}) {
  const [picked, setPicked] = useState(selected);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chosen = options.filter((o) => picked.includes(o.id)); // a number removed from the list drops out

  useEffect(() => {
    const form = box.current?.closest("form");
    if (!clearOnReset || !form) return;
    const clear = () => {
      setPicked([]);
      setOpen(false);
    };
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, [clearOnReset]);

  return (
    <div ref={box} className="max-w-md">
      <span className="label">Transfer numbers</span>
      {chosen.map((o) => <input key={o.id} type="hidden" name="numberIds" value={o.id} />)}
      <button
        type="button"
        className="input flex items-center gap-2 text-left"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Transfer numbers for ${who}`}
      >
        <span className={`truncate ${chosen.length ? "" : "text-slate-500"}`}>
          {chosen.length ? chosen.map((o) => o.display).join(", ") : "Choose numbers"}
        </span>
        <span className="ml-auto text-xs text-slate-500" aria-hidden="true">▾</span>
      </button>
      {open && (
        // In the page flow (not floating), so the open list never covers the Save button
        <div className="mt-1 max-h-60 overflow-y-auto rounded-xl border border-line bg-panel p-1" role="group" aria-label={`Numbers for ${who}`}>
          {options.length === 0 && <p className="p-2 text-sm text-slate-500">No numbers yet. Add one under “Transfer numbers” at the top of this page.</p>}
          {options.map((o) => {
            const on = picked.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${on ? "bg-panel-3" : "hover:bg-panel-2"}`}
                onClick={() => setPicked((p) => (on ? p.filter((id) => id !== o.id) : [...p, o.id]))}
              >
                <span className="w-4 text-emerald-700" aria-hidden="true">{on ? "✓" : ""}</span>
                <span>{o.display}</span>
                {o.label && <span className="text-xs text-slate-500">{o.label}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
