"use client";
import { useActionState, useEffect, useId, useRef, useTransition } from "react";
import { Loader2, TicketPercent, X } from "lucide-react";
import { applyCouponAction, removeCouponAction, type CartActionState } from "@/app/(storefront)/carrinho/actions";

type Props = {
  applied: string | null; problem: string | null;
  /** Arq 49 (checkout): o cupom foi aplicado ou removido no servidor — a tela pede os valores de novo ao servidor. */
  onChanged?: () => void;
  /** Arq 49 (checkout): começou/terminou um envio (só nas TRANSIÇÕES; ao desmontar no meio, avisa o fim) — o "Finalizar" espera. */
  onBusyChange?: (busy: boolean) => void;
  /** Arq 49 (checkout): pedido sendo finalizado — nada de mexer no cupom. */
  disabled?: boolean;
};

/**
 * Cupom = desconto do PEDIDO (R11), validado e recalculado no servidor a cada leitura. Aqui só vai o código. A MESMA caixa no carrinho
 * e no checkout (Arq 49, docs/03-funcionalidades/CUPOM_NO_CHECKOUT.md): mesmas actions, mesmas frases, mesmo limite de tentativas (R-149).
 */
export function CouponBox({ applied, problem, onChanged, onBusyChange, disabled = false }: Props) {
  const [state, action, pending] = useActionState<CartActionState, FormData>(applyCouponAction, {});
  const [removing, startRemove] = useTransition();
  const busy = pending || removing;
  const ids = { input: useId(), msg: useId() };
  const cb = useRef({ onChanged, onBusyChange }); cb.current = { onChanged, onBusyChange };
  // cada envio devolve um estado NOVO: aplicado com sucesso → a tela recalcula (e o foco vai para o "aplicado", que substitui o campo)
  const focusNext = useRef<"applied" | "summary" | null>(null);
  useEffect(() => { if (state.ok) { focusNext.current = "applied"; cb.current.onChanged?.(); } }, [state]);
  // pendente só nas transições: o 1º render (false) não avisa nada; desmontar no meio solta o "Finalizar"
  const reported = useRef(false);
  useEffect(() => { if (busy !== reported.current) { reported.current = busy; cb.current.onBusyChange?.(busy); } }, [busy]);
  useEffect(() => () => { if (reported.current) cb.current.onBusyChange?.(false); }, []);
  const appliedRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const target = focusNext.current === "applied" && applied ? appliedRef.current : focusNext.current === "summary" && !applied ? summaryRef.current : null;
    if (target) { focusNext.current = null; target.focus({ preventScroll: true }); }
    // aplicado, mas sem efeito nesta entrega (r250 M-2): o aviso é lido pelo role="alert"; o foco não salta depois, ao trocar a entrega
    else if (focusNext.current === "applied" && !applied && problem) focusNext.current = null;
  }, [applied, problem]);
  const remove = () => startRemove(async () => { await removeCouponAction(); focusNext.current = "summary"; cb.current.onChanged?.(); });

  // flex-wrap: na coluna estreita do resumo (checkout) o "Remover" desce de linha em vez de vazar da caixa
  if (applied) return (<div ref={appliedRef} tabIndex={-1} role="status" className="flex flex-wrap items-center justify-between gap-x-2 rounded-xl bg-st-soft px-3.5 py-1 text-sm">
    <span className="inline-flex min-w-0 items-center gap-2 py-1"><TicketPercent className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">Cupom <b>{applied}</b> aplicado</span></span>
    <button type="button" onClick={remove} disabled={disabled || busy} className="inline-flex min-h-10 items-center gap-1 text-st-muted hover:text-st-ink disabled:opacity-60">
      {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <X className="h-3.5 w-3.5" aria-hidden />}Remover<span className="sr-only"> cupom</span></button></div>);
  const msg = state.error ?? problem;
  return (<details className="group" open={!!msg}>
    <summary ref={summaryRef} className="inline-flex min-h-10 cursor-pointer list-none items-center gap-2 text-sm text-st-muted hover:text-st-ink [&::-webkit-details-marker]:hidden">
      <TicketPercent className="h-4 w-4" aria-hidden /><span className="st-link py-0.5">Tenho um cupom de desconto</span></summary>
    <form action={action} className="mt-2">
      <label htmlFor={ids.input} className="sr-only">Código do cupom</label>
      <div className="flex gap-2">
        <input id={ids.input} name="code" placeholder="Código do cupom" autoComplete="off" aria-invalid={msg ? true : undefined} aria-describedby={msg ? ids.msg : undefined}
          className="h-11 min-w-0 flex-1 rounded-xl border border-st-line bg-st-surface px-3.5 text-sm uppercase outline-none transition-colors placeholder:normal-case focus:border-st-ink" />
        <button disabled={disabled || busy} className="st-btn st-btn-secondary min-h-11 shrink-0 px-4 text-sm">{pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Aplicar</button></div>
      {msg && <p id={ids.msg} role="alert" className="mt-1.5 text-sm text-amber-700 dark:text-amber-300">{msg}</p>}
    </form>
  </details>);
}
