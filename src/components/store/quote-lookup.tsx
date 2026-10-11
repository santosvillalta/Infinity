"use client";
import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Loader2, LogOut, Mail, RefreshCw, ShieldCheck, X } from "lucide-react";
import { leaveQuoteViewerAction, requestQuoteListCodeAction, respondQuoteAction, verifyQuoteListCodeAction, type RespondState } from "@/app/(storefront)/orcamento/actions";
import { FIELD } from "./guided-form";

const ALERT = "rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200";
const ERR = "mt-1 text-sm text-amber-700 dark:text-amber-300";

/**
 * SEC-01B — acompanhar orçamentos SEM conta e SEM número: e-mail da solicitação → código nesse e-mail → lista dos
 * orçamentos desse e-mail. A resposta ao pedir o código é sempre a mesma (neutra). O e-mail e o código nunca vão para a
 * URL; o código é conferido só quando o cliente pede (nada por dígito). `numero` (de um link antigo) só diz para onde
 * voltar depois — não abre nada.
 */
export function QuoteEmailLookup({ codeMinutes, numero }: { codeMinutes: number; numero?: string | null }) {
  const [step, setStep] = useState<"form" | "code">("form");
  const [email, setEmail] = useState(""); const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ email?: string; code?: string }>({});
  const [resent, setResent] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ids = { email: useId(), code: useId(), status: useId() };
  const emailRef = useRef<HTMLInputElement>(null); const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step === "code") codeRef.current?.focus(); }, [step]);

  const ask = (again = false) => start(async () => {
    setError(null); setFieldError({});
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setFieldError({ email: "Informe um e-mail válido." }); emailRef.current?.focus(); return; }
    const r = await requestQuoteListCodeAction(email);
    if (!r.ok) { if (step === "form" && /e-mail válido/.test(r.error)) { setFieldError({ email: r.error }); emailRef.current?.focus(); } else setError(r.error); return; }
    setResent(again); setCode(""); setStep("code");
    if (again) codeRef.current?.focus();
  });
  const verify = () => start(async () => {
    setError(null); setFieldError({});
    if (code.length !== 6) { setFieldError({ code: "Digite os 6 dígitos do código." }); codeRef.current?.focus(); return; }
    const r = await verifyQuoteListCodeAction(email, code);
    if (!r.ok) {
      if (/Código inválido/.test(r.error)) { setFieldError({ code: "Código inválido ou expirado. Confira os números ou peça um novo código." }); codeRef.current?.focus(); }
      else setError(r.error);
      return;
    }
    // URL limpa (nada de e-mail de links antigos); mantém só o número a abrir, se houver
    router.replace(numero && /^\d{1,12}$/.test(numero) ? `/orcamento?numero=${numero}` : "/orcamento?acompanhar=1");
    router.refresh();
  });

  return (<div className="rounded-2xl border border-st-line bg-st-surface p-5 sm:p-7">
    {error && <p role="alert" className={`mb-5 ${ALERT}`}>{error}</p>}
    {step === "form" ? <form onSubmit={(e) => { e.preventDefault(); ask(); }} noValidate>
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Passo 1 de 2</p>
      <h3 className="mt-1 text-xl font-semibold tracking-tight">Informe o e-mail do pedido</h3>
      <p className="mt-1.5 text-sm text-st-muted">Enviamos um código para confirmar que o e-mail é seu. Não precisa do número do orçamento.</p>
      <label htmlFor={ids.email} className="mt-5 block text-sm font-medium">E-mail usado na solicitação</label>
      <input ref={emailRef} id={ids.email} value={email} onChange={(e) => setEmail(e.target.value.trim().slice(0, 254))} type="email" inputMode="email" autoComplete="email"
        aria-invalid={fieldError.email ? true : undefined} aria-describedby={fieldError.email ? `${ids.email}-e` : undefined} className={FIELD} />
      {fieldError.email && <p id={`${ids.email}-e`} className={ERR}>{fieldError.email}</p>}
      <button disabled={pending} className="st-btn st-btn-primary mt-5 w-full sm:w-auto disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Mail className="h-4 w-4" aria-hidden />}Receber código</button>
    </form> : <form onSubmit={(e) => { e.preventDefault(); verify(); }} noValidate>
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Passo 2 de 2</p>
      <h3 className="mt-1 text-xl font-semibold tracking-tight">Digite o código</h3>
      <p id={ids.status} role="status" className="mt-1.5 text-sm text-st-muted">Se houver orçamentos para <b className="break-all font-semibold text-st-ink">{email}</b>{resent
        ? `, você receberá um novo código nesse e-mail. O código anterior deixa de valer. Ele vale por ${codeMinutes} minutos.`
        : `, você receberá um código de 6 dígitos nesse e-mail. Ele vale por ${codeMinutes} minutos.`}</p>
      <label htmlFor={ids.code} className="mt-5 block text-sm font-medium">Código de 6 dígitos</label>
      <input ref={codeRef} id={ids.code} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={12}
        aria-invalid={fieldError.code ? true : undefined} aria-describedby={[`${ids.code}-h`, fieldError.code ? `${ids.code}-e` : ""].filter(Boolean).join(" ")}
        className={`${FIELD} max-w-[16rem] text-center text-2xl font-semibold tracking-[0.4em] tabular-nums`} />
      <p id={`${ids.code}-h`} className="mt-1 text-xs text-st-muted">Pode colar o código. Não chegou? Confira a caixa de spam.</p>
      {fieldError.code && <p id={`${ids.code}-e`} className={ERR}>{fieldError.code}</p>}
      <button disabled={pending} className="st-btn st-btn-primary mt-5 w-full sm:w-auto disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="h-4 w-4" aria-hidden />}Ver meus orçamentos</button>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-st-line pt-3">
        <button type="button" disabled={pending} onClick={() => { setStep("form"); setError(null); setFieldError({}); setCode(""); setResent(false); requestAnimationFrame(() => emailRef.current?.focus()); }}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-st-muted hover:text-st-ink disabled:opacity-60"><ArrowLeft className="h-4 w-4" aria-hidden />Usar outro e-mail</button>
        <button type="button" disabled={pending} onClick={() => ask(true)} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-st-muted hover:text-st-ink disabled:opacity-60"><RefreshCw className="h-4 w-4" aria-hidden />Pedir novo código</button>
      </div>
    </form>}
  </div>);
}

/** "Sair desta consulta": revoga a sessão no servidor (este navegador deixa de ver a lista). */
export function LeaveQuoteViewer() {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (<button type="button" disabled={pending} onClick={() => start(async () => { await leaveQuoteViewerAction(); router.refresh(); })}
    className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm text-st-muted underline-offset-4 hover:text-st-ink hover:underline disabled:opacity-60">
    {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4" aria-hidden />}Sair desta consulta</button>);
}

/**
 * Decisão sobre um orçamento enviado: Aprovar (principal), Falar com a equipe (alternativa, vem em `help`) e Recusar
 * (secundária, com confirmação). O formulário manda só o id e a escolha; o SERVIDOR decide se este navegador pode e se
 * o orçamento ainda aceita resposta (estado, validade, transição condicional, auditoria). Botões travam no envio — isso
 * só evita clique repetido; a proteção é a do servidor (resposta repetida é idempotente).
 */
/** `seenTotalCents` (R-102): o total que ESTA página mostra — vai junto da aprovação; se mudou, o servidor recusa. */
export function QuoteDecision({ quoteId, number, help, seenTotalCents }: { quoteId: string; number: string; help: React.ReactNode; seenTotalCents: number | null }) {
  const [state, action, pending] = useActionState<RespondState, FormData>(respondQuoteAction, {});
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const ids = { confirm: useId() };
  const confirmRef = useRef<HTMLHeadingElement>(null); const rejectRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirm) confirmRef.current?.focus(); }, [confirm]);
  // decisão já registrada em outra aba: fecha a confirmação e deixa só o aviso com "Ver situação atual"
  useEffect(() => { if (state.conflict) setConfirm(false); }, [state]);
  const close = () => { setConfirm(false); requestAnimationFrame(() => rejectRef.current?.focus()); };

  return (<div className="rounded-2xl border border-st-line-strong bg-st-surface p-5 sm:p-6">
    <h3 className="text-lg font-semibold tracking-tight">Sua resposta</h3>
    <p className="mt-1 text-sm text-st-muted">Confira os itens e os valores acima. Aprovar registra sua concordância com este orçamento; a equipe entra em contato para os próximos passos.</p>
    <div aria-live="polite" className="empty:hidden">
      {state.error && <div role="alert" className={`mt-4 ${ALERT}`}><p>{state.error}</p>
        {state.conflict && <button type="button" onClick={() => router.refresh()} className="mt-2 inline-flex min-h-10 items-center gap-1.5 font-medium underline underline-offset-4"><RefreshCw className="h-4 w-4" aria-hidden />Ver situação atual</button>}</div>}
      {state.ok && <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{state.ok}</p>}
      {pending && <p className="sr-only">Registrando sua resposta.</p>}
    </div>
    <form action={action} className="mt-5">
      <input type="hidden" name="quoteId" value={quoteId} />
      <input type="hidden" name="seenTotalCents" value={seenTotalCents ?? ""} />
      {!confirm ? (<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
        <button name="accept" value="1" disabled={pending} className="st-btn st-btn-primary w-full sm:w-auto disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}Aprovar orçamento</button>
        <div className="sm:min-w-[14rem]">{help}</div>
        <button ref={rejectRef} type="button" disabled={pending} onClick={() => setConfirm(true)}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium text-st-ink underline underline-offset-4 hover:bg-st-soft disabled:opacity-60 sm:ml-auto">Recusar orçamento</button>
      </div>) : (<div id={ids.confirm} role="group" aria-labelledby={`${ids.confirm}-t`} className="rounded-xl border border-st-line-strong bg-st-soft p-4">
        <h4 id={`${ids.confirm}-t`} ref={confirmRef} tabIndex={-1} className="font-semibold outline-none">Recusar o orçamento #{number}?</h4>
        <p className="mt-1 text-sm text-st-muted">Sua recusa fica registrada e o orçamento não poderá ser aprovado depois pelo site. Se quiser outra proposta, fale com a equipe.</p>
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row">
          <button type="button" disabled={pending} onClick={close} className="st-btn text-st-ink hover:bg-st-surface disabled:opacity-60"><X className="h-4 w-4" aria-hidden />Cancelar</button>
          <button name="accept" value="0" disabled={pending} className="st-btn st-btn-secondary disabled:opacity-60">{pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Sim, recusar orçamento</button>
        </div>
      </div>)}
    </form>
  </div>);
}
