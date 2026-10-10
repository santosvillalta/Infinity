"use client";
import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Search, ShieldCheck } from "lucide-react";
import { requestQuoteCodeAction, respondQuoteAction, verifyQuoteCodeAction, type RespondState } from "@/app/(storefront)/orcamento/actions";

/**
 * SEC-01 — acompanhar orçamento SEM conta: número + e-mail da solicitação → código no e-mail → orçamento.
 * Mesmo fluxo de `account/guest-lookup.tsx` (consulta de pedido). O e-mail nunca vai para a URL.
 */
export function QuoteLookup({ codeMinutes, defaultNumber }: { codeMinutes: number; defaultNumber?: string }) {
  const [step, setStep] = useState<"form" | "code">("form");
  const [num, setNum] = useState((defaultNumber ?? "").replace(/\D/g, "").slice(0, 12)); const [email, setEmail] = useState(""); const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ids = { num: useId(), email: useId(), code: useId() };
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step === "code") codeRef.current?.focus(); }, [step]);
  const input = "mt-1.5 h-12 w-full rounded-xl border border-st-line bg-st-surface px-3.5 text-[0.95rem] outline-none focus:border-st-ink";

  const ask = () => start(async () => {
    setError(null);
    const r = await requestQuoteCodeAction(num, email);
    if (!r.ok) { setError(r.error); return; }
    setStep("code");
  });
  const verify = () => start(async () => {
    setError(null);
    const r = await verifyQuoteCodeAction(num, email, code);
    if (!r.ok) { setError(r.error); return; }
    router.replace(`/orcamento?numero=${num}`);
    router.refresh();
  });

  return (<div className="mb-6">
    <div aria-live="polite" className="empty:hidden">{error && <p role="alert" className="mb-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{error}</p>}</div>
    {step === "form" ? <form onSubmit={(e) => { e.preventDefault(); ask(); }} noValidate className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-end">
      <label htmlFor={ids.num} className="block text-sm font-medium">Número<input id={ids.num} value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" className={input} /></label>
      <label htmlFor={ids.email} className="block text-sm font-medium">E-mail da solicitação<input id={ids.email} value={email} onChange={(e) => setEmail(e.target.value.trim())} type="email" inputMode="email" autoComplete="email" className={input} /></label>
      <button disabled={pending} className="st-btn st-btn-secondary min-h-12 disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}Consultar</button>
    </form> : <form onSubmit={(e) => { e.preventDefault(); verify(); }} noValidate className="max-w-sm">
      <button type="button" onClick={() => { setStep("form"); setError(null); setCode(""); }} className="-ml-2 inline-flex min-h-10 items-center gap-1 rounded-full px-2 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button>
      <p className="mt-2 text-sm text-st-muted">Se o número e o e-mail corresponderem a um orçamento, enviaremos um código para esse e-mail. Ele vale por {codeMinutes} minutos.</p>
      <label htmlFor={ids.code} className="mt-4 block text-sm font-medium">Código de 6 dígitos</label>
      <input ref={codeRef} id={ids.code} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${input} text-center text-2xl font-semibold tracking-[0.5em] tabular-nums`} />
      <button disabled={pending || code.length !== 6} className="st-btn st-btn-primary mt-4 min-h-12 w-full disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="h-4 w-4" aria-hidden />}Ver orçamento</button>
    </form>}
  </div>);
}

/** Aceitar/recusar: manda só o id e a escolha; o servidor decide se este navegador pode. Botões travam durante o envio. */
export function QuoteResponse({ quoteId }: { quoteId: string }) {
  const [state, action, pending] = useActionState<RespondState, FormData>(respondQuoteAction, {});
  return (<div className="mt-4">
    <div aria-live="polite" className="empty:hidden">
      {state.error && <p role="alert" className="mb-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{state.error}</p>}
      {state.ok && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{state.ok}</p>}
    </div>
    <form action={action} className="flex flex-wrap gap-2">
      <input type="hidden" name="quoteId" value={quoteId} />
      <button name="accept" value="1" disabled={pending} className="min-h-11 rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-60">Aceitar orçamento</button>
      <button name="accept" value="0" disabled={pending} className="min-h-11 rounded border border-black/20 px-4 py-2 disabled:opacity-60 dark:border-white/20">Recusar</button>
    </form>
  </div>);
}
