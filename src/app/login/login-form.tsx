"use client";
import { useActionState } from "react";
import { PasswordInput } from "@/components/password-input";
import { login } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, { error: "" });
  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="text-sm font-medium text-slate-700">Email</span>
        <input name="email" type="email" required autoComplete="username" className="input mt-1" />
      </label>
      <div>
        <label htmlFor="password" className="text-sm font-medium text-slate-700">Password</label>
        <PasswordInput id="password" name="password" required autoComplete="current-password" className="mt-1" />
      </div>
      {state.error && <p className="text-sm text-red-600" role="alert">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn-primary w-full" aria-busy={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
