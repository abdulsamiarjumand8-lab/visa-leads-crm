"use client";
import { useActionState, useEffect, useRef } from "react";

type State = { error?: string; ok?: string };

/** A form wired to a server action that returns { error } or { ok }, showing the result. */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  className = "space-y-3",
  resetOnSuccess = false,
}: {
  action: (prev: State, form: FormData) => Promise<State>;
  children: React.ReactNode;
  submitLabel?: string;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state.ok) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
        {state.error && <p className="text-sm text-red-600" role="alert">{state.error}</p>}
        {state.ok && <p className="text-sm text-emerald-700" role="status">{state.ok}</p>}
      </div>
    </form>
  );
}
