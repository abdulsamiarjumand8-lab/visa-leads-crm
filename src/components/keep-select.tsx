"use client";
// A dropdown for forms that stay on the page after saving. React resets a form once its action has
// run, which puts a plain <select defaultValue> back to the value the page was opened with; the next
// Save would then undo the change. This one keeps what was chosen, and follows the saved value.
import { useEffect, useRef } from "react";

export function KeepSelect({ value, children, ...props }: { value: string } & Omit<React.ComponentProps<"select">, "value" | "defaultValue" | "onChange" | "ref">) {
  const ref = useRef<HTMLSelectElement>(null);
  const chosen = useRef(value);

  useEffect(() => {
    chosen.current = value;
    if (ref.current) ref.current.value = value;
  }, [value]);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    // The event comes just before the browser resets the fields
    const restore = () => queueMicrotask(() => {
      if (ref.current) ref.current.value = chosen.current;
    });
    form.addEventListener("reset", restore);
    return () => form.removeEventListener("reset", restore);
  }, []);

  return (
    <select {...props} ref={ref} defaultValue={value} onChange={(e) => { chosen.current = e.target.value; }}>
      {children}
    </select>
  );
}
