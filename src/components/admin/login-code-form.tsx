"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { verifyLoginCodeAction, type LoginState } from "@/app/(admin)/admin/actions";
import { Button, ButtonLink, inputClass } from "./ui";

/**
 * 2º passo do login (B1 — R-02): o mesmo campo aceita os 6 dígitos do aplicativo OU um código de recuperação (o servidor decide
 * pelo formato). "Usar um código de recuperação" só troca o rótulo e o teclado do celular (letras em vez de números).
 */
export function LoginCodeForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(verifyLoginCodeAction, {});
  const [recovery, setRecovery] = useState(false);
  if (state.expired) {
    return (
      <div className="grid gap-4">
        <p role="alert" className="rounded-lg border border-ad-danger/25 bg-ad-danger-bg px-3 py-2 text-sm text-ad-danger">{state.error}</p>
        <ButtonLink href={`/admin/login?callbackUrl=${encodeURIComponent(callbackUrl)}`} className="w-full">Entrar de novo</ButtonLink>
      </div>
    );
  }
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <label className="grid gap-1.5 text-sm font-medium">{recovery ? "Código de recuperação" : "Código de 6 dígitos"}
        <input key={recovery ? "rc" : "totp"} name="code" required autoFocus inputMode={recovery ? "text" : "numeric"} autoComplete={recovery ? "off" : "one-time-code"}
          maxLength={13} spellCheck={false} autoCapitalize="none" placeholder={recovery ? "abcde-fghij" : undefined}
          aria-describedby="codigo-ajuda" className={`${inputClass} text-lg ${recovery ? "tracking-wider" : "tracking-[0.3em]"}`} /></label>
      <p id="codigo-ajuda" className="-mt-2 text-xs text-ad-muted">
        {recovery ? "Um dos 10 códigos que você guardou ao ativar. Cada um vale uma vez só." : "O código muda a cada 30 segundos. Se não bater, confira se a hora do celular está automática."}
      </p>
      {state.error && <p role="alert" className="rounded-lg border border-ad-danger/25 bg-ad-danger-bg px-3 py-2 text-sm text-ad-danger">{state.error}</p>}
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Conferindo…" : "Confirmar e entrar"}</Button>
      {recovery ? (
        <button type="button" onClick={() => setRecovery(false)} className="text-sm underline underline-offset-2 hover:text-ad-ink">Voltar para o código do aplicativo</button>
      ) : (
        <div className="rounded-lg border border-ad-line px-3 py-2 text-sm">
          <p className="font-medium">Perdeu o celular?</p>
          <p className="mt-1 text-ad-muted">Use um dos códigos de recuperação que você guardou ao ativar. Depois, em Segurança, toque em “Trocar de celular” e confirme com <b className="font-medium">outro</b> código de recuperação e a sua senha: o celular novo vem com 10 códigos novos.</p>
          <button type="button" onClick={() => setRecovery(true)} className="mt-2 font-medium underline underline-offset-2 hover:text-ad-ink">Usar um código de recuperação</button>
          <p className="mt-2 text-xs text-ad-muted">Sem o celular e sem os códigos: peça a outro administrador para redefinir a sua verificação em duas etapas (tela Usuários). Se você é o único administrador, quem cuida do servidor roda o comando de emergência no servidor (plano de emergência).</p>
        </div>
      )}
      <p className="text-center text-xs text-ad-muted"><Link href="/admin/login" className="underline underline-offset-2 hover:text-ad-ink">Entrar com outra conta</Link></p>
    </form>
  );
}
