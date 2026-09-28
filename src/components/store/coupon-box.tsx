"use client";
import { useActionState, useId } from "react";
import { Loader2, TicketPercent, X } from "lucide-react";
import { applyCouponAction, removeCouponAction, type CartActionState } from "@/app/(storefront)/carrinho/actions";

/** Cupom = desconto do PEDIDO (R11), validado e recalculado no servidor a cada leitura. Aqui só vai o código. */
export function CouponBox({ applied, problem }: { applied: string | null; problem: string | null }) {
  const [state, action, pending] = useActionState<CartActionState, FormData>(applyCouponAction, {});
  const ids = { input: useId(), msg: useId() };
  if (applied) return (<div className="flex items-center justify-between gap-2 rounded-xl bg-st-soft px-3.5 py-2 text-sm">
    <span className="inline-flex items-center gap-2"><TicketPercent className="h-4 w-4" aria-hidden />Cupom <b>{applied}</b> aplicado</span>
    <form action={removeCouponAction}><button className="inline-flex min-h-10 items-center gap-1 text-st-muted hover:text-st-ink"><X className="h-3.5 w-3.5" aria-hidden />Remover<span className="sr-only"> cupom</span></button></form></div>);
  const msg = state.error ?? problem;
  return (<details className="group" open={!!msg}>
    <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-2 text-sm text-st-muted hover:text-st-ink [&::-webkit-details-marker]:hidden">
      <TicketPercent className="h-4 w-4" aria-hidden /><span className="st-link py-0.5">Tenho um cupom de desconto</span></summary>
    <form action={action} className="mt-2">
      <label htmlFor={ids.input} className="sr-only">Código do cupom</label>
      <div className="flex gap-2">
        <input id={ids.input} name="code" placeholder="Código do cupom" autoComplete="off" aria-invalid={msg ? true : undefined} aria-describedby={msg ? ids.msg : undefined}
          className="h-11 min-w-0 flex-1 rounded-xl border border-st-line bg-st-surface px-3.5 text-sm uppercase outline-none transition-colors placeholder:normal-case focus:border-st-ink" />
        <button disabled={pending} className="st-btn st-btn-secondary min-h-11 shrink-0 px-4 text-sm">{pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Aplicar</button></div>
      {msg && <p id={ids.msg} role="alert" className="mt-1.5 text-sm text-amber-700 dark:text-amber-300">{msg}</p>}
    </form>
  </details>);
}
