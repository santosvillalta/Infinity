"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Search, ShieldCheck } from "lucide-react";
import { requestOrderCodeAction, verifyOrderCodeAction } from "@/app/(storefront)/meus-pedidos/actions";

/**
 * Consulta de pedido SEM conta: número + e-mail da compra → código no e-mail → página do pedido.
 * O endereço, os dados e o pagamento só aparecem depois do código (antes, bastava saber o e-mail).
 */
/** `initialNumber`: número do pedido já preenchido (R-87: "Pagar" de um pedido feito sem entrar na conta, orçamento convertido). */
export function GuestLookup({ codeMinutes, initialNumber = "" }: { codeMinutes: number; initialNumber?: string }) {
  const [step, setStep] = useState<"form" | "code">("form");
  const [num, setNum] = useState(initialNumber.replace(/\D/g, "").slice(0, 12)); const [email, setEmail] = useState(""); const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ids = { num: useId(), email: useId(), code: useId() };
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step === "code") codeRef.current?.focus(); }, [step]);
  const input = "mt-1.5 h-12 w-full rounded-xl border border-st-line bg-st-surface px-3.5 text-[0.95rem] outline-none focus:border-st-ink";

  const ask = () => start(async () => {
    setError(null);
    const r = await requestOrderCodeAction(num, email);
    if (!r.ok) { setError(r.error); return; }
    setStep("code");
  });
  const verify = () => start(async () => {
    setError(null);
    const r = await verifyOrderCodeAction(num, email, code);
    if (!r.ok) { setError(r.error); return; }
    router.push(`/pedido/${r.orderId}`);
  });

  return (<div>
    <div aria-live="polite" className="empty:hidden">{error && <p role="alert" className="mb-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{error}</p>}</div>
    {step === "form" ? <form onSubmit={(e) => { e.preventDefault(); ask(); }} noValidate className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end">
      <label htmlFor={ids.num} className="block text-sm font-medium">Nº do pedido<input id={ids.num} value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" className={input} /></label>
      <label htmlFor={ids.email} className="block text-sm font-medium">E-mail usado na compra<input id={ids.email} value={email} onChange={(e) => setEmail(e.target.value.trim())} type="email" inputMode="email" autoComplete="email" className={input} /></label>
      <button disabled={pending} className="st-btn st-btn-secondary min-h-12 disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}Consultar</button>
    </form> : <form onSubmit={(e) => { e.preventDefault(); verify(); }} noValidate className="max-w-sm">
      <button type="button" onClick={() => { setStep("form"); setError(null); }} className="-ml-2 inline-flex min-h-10 items-center gap-1 rounded-full px-2 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button>
      <p className="mt-2 text-sm text-st-muted">Se o número e o e-mail corresponderem a um pedido, enviaremos um código para esse e-mail. Ele vale por {codeMinutes} minutos.</p>
      <label htmlFor={ids.code} className="mt-4 block text-sm font-medium">Código de 6 dígitos</label>
      <input ref={codeRef} id={ids.code} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${input} text-center text-2xl font-semibold tracking-[0.5em] tabular-nums`} />
      <button disabled={pending || code.length !== 6} className="st-btn st-btn-primary mt-4 min-h-12 w-full disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="h-4 w-4" aria-hidden />}Ver pedido</button>
    </form>}
  </div>);
}
