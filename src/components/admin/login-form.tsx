"use client";
import { useActionState } from "react";
import { signInAction, type LoginState } from "@/app/(admin)/admin/actions";
import { Button, inputClass } from "./ui";

/** Prévia UI/UX: mesmos campos, nomes e rótulos de antes — só passa a usar o design system do painel (tokens `ad-*`). */
export function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signInAction, {});
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <label className="grid gap-1.5 text-sm font-medium">E-mail
        <input name="email" type="email" required autoComplete="username" className={inputClass} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Senha
        <input name="password" type="password" required minLength={8} autoComplete="current-password" className={inputClass} /></label>
      {state.error && <p role="alert" className="rounded-lg border border-ad-danger/25 bg-ad-danger-bg px-3 py-2 text-sm text-ad-danger">{state.error}</p>}
      <Button type="submit" disabled={pending} className="mt-1 w-full">{pending ? "Entrando…" : "Entrar"}</Button>
    </form>
  );
}
