"use client";
import { useActionState, useState } from "react";
import { Button, ButtonLink, Feedback, inputClass } from "./ui";
import { StepUpField } from "./step-up-field";
import type { CodesState } from "@/app/(admin)/admin/seguranca/actions";
import type { StepUpView } from "@/modules/auth/step-up";
import { brand } from "@config/brand-text";

type CodesAction = (s: CodesState, fd: FormData) => Promise<CodesState>;

/**
 * Os 10 códigos de recuperação, mostrados UMA vez (B1 — R-02): copiar, baixar em .txt e confirmar que guardou antes de seguir.
 * Ficam só na memória desta página: recarregar some com eles (no banco, só o hash).
 */
export function RecoveryCodesPanel({ codes, account, continueHref }: { codes: string[]; account: string; continueHref: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = [`Códigos de recuperação do painel ${brand.of} — ${account}`, "Cada código vale uma vez. Guarde em lugar seguro.", "", ...codes].join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "infinity-codigos-de-recuperacao.txt"; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <div className="grid gap-3" data-testid="codigos-recuperacao">
      <Feedback kind="success">Verificação em duas etapas pronta. Agora guarde os códigos de recuperação.</Feedback>
      <p className="text-sm">Se você perder o celular, cada código abaixo deixa você entrar <b>uma vez</b>. <b>Eles não aparecem de novo.</b> Guarde num lugar seguro (papel numa gaveta, gerenciador de senhas) — nunca num print solto no celular.</p>
      <ol className="grid grid-cols-2 gap-2 rounded-lg border border-ad-line bg-ad-base p-3 font-mono text-sm sm:grid-cols-2" aria-label="Códigos de recuperação">
        {codes.map((c) => <li key={c} className="select-all">{c}</li>)}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? "Copiado" : "Copiar os códigos"}</Button>
        <Button type="button" variant="secondary" size="sm" onClick={download}>Baixar arquivo .txt</Button>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-1 h-4 w-4" />Guardei os 10 códigos em um lugar seguro.</label>
      {saved ? <ButtonLink href={continueHref} className="w-full sm:w-auto">Continuar</ButtonLink>
        : <p className="text-xs text-ad-muted">Marque a caixa acima para continuar.</p>}
    </div>
  );
}

/** Confirma a ativação (ou a troca de celular) com o código que o aplicativo mostra para o QR novo. */
export function EnrollConfirmForm({ action, account, continueHref }: { action: CodesAction; account: string; continueHref: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  if (state.recoveryCodes) return <RecoveryCodesPanel codes={state.recoveryCodes} account={account} continueHref={continueHref} />;
  return (
    <form action={formAction} className="grid gap-3">
      <label className="grid gap-1.5 text-sm font-medium">Código de 6 dígitos que aparece no aplicativo
        <input name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} spellCheck={false}
          className={`${inputClass} max-w-[12rem] text-lg tracking-[0.3em]`} /></label>
      {state.error && <Feedback kind="error">{state.error}</Feedback>}
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">{pending ? "Conferindo…" : "Confirmar e ativar"}</Button>
    </form>
  );
}

/** "Gerar novos códigos de recuperação" (ação crítica: pede o código do aplicativo). */
export function RegenerateCodesForm({ action, account, stepUp }: { action: CodesAction; account: string; stepUp: StepUpView }) {
  const [state, formAction, pending] = useActionState(action, {});
  if (state.recoveryCodes) return <RecoveryCodesPanel codes={state.recoveryCodes} account={account} continueHref="/admin/seguranca" />;
  return (
    <form action={formAction} onSubmit={(e) => { if (!window.confirm("Gerar novos códigos? Os códigos antigos deixam de valer na hora.")) e.preventDefault(); }} className="grid gap-2">
      {state.error && <Feedback kind="error">{state.error}</Feedback>}
      <StepUpField stepUp={stepUp} id="su-codigos" always recovery />
      <Button type="submit" variant="secondary" size="sm" disabled={pending} className="justify-self-start">{pending ? "Gerando…" : "Gerar novos códigos"}</Button>
    </form>
  );
}
