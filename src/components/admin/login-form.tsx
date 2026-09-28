"use client";
import { useActionState } from "react";
import { signInAction, type LoginState } from "@/app/(admin)/admin/actions";

export function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signInAction, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <label className="text-sm">E-mail<input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent" /></label>
      <label className="text-sm">Senha<input name="password" type="password" required minLength={8} autoComplete="current-password" className="mt-1 w-full rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent" /></label>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      <button type="submit" disabled={pending} className="mt-2 rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-60">{pending ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}
