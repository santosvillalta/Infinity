"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileJson, FileText, MailCheck, Trash2, Undo2 } from "lucide-react";
import { cancelDeletionAction, confirmDeletionAction, confirmEmailChangeAction, requestDataExportCodeAction, requestDeletionCodeAction, requestEmailChangeAction, type PrivacyState } from "@/app/(storefront)/minha-conta/privacidade/actions";
import { ErrorBox, Field, SubmitButton } from "./auth-forms";

/**
 * "Seus dados e privacidade" (LGPD, PR-L3 — R-08 §15). Cada quadro tem o SEU formulário com id próprio (`#baixar-dados`,
 * `#trocar-email`, `#excluir-conta`, `#cancelar-exclusao`): os E2E miram o formulário, nunca um rótulo repetido (V-29, V-47).
 * Erros com aria-live e o campo marcado; nada essencial depende de hover.
 */
const onlyDigits = (v: string) => v.replace(/\D/g, "").slice(0, 6);
const codeCls = "text-center text-2xl font-semibold tracking-[0.5em] tabular-nums";

function useFocusError(state: PrivacyState | null) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state && !state.ok) ref.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [state]);
  return ref;
}

const NOTICE = { limite: "Você já baixou seus dados 3 vezes hoje. Tente de novo amanhã.", erro: "Não foi possível gerar o arquivo agora. Tente de novo em alguns minutos.",
  codigo: "Código inválido ou expirado. Peça outro código.", bloqueado: "Muitas tentativas erradas. Aguarde 24 horas ou fale com o nosso atendimento." } as const;

/**
 * "Baixar meus dados" em dois passos (ALTA-1 da revisão do #103): (1) `#baixar-dados` pede o código ao e-mail; (2) `#baixar-dados-codigo` é um
 * formulário comum (POST para a rota, sem depender de JavaScript para baixar) com o código e o formato. Um código = um arquivo.
 */
export function DownloadDataForm({ notice }: { notice: keyof typeof NOTICE | null }) {
  const [step, setStep] = useState<"start" | "code">(notice === "codigo" ? "code" : "start");
  const [code, setCode] = useState("");
  const [state, setState] = useState<PrivacyState | null>(null);
  const [pending, start] = useTransition();
  const errId = useId();
  const error = state && !state.ok ? state.error : notice ? NOTICE[notice] : null;
  if (step === "start") return (<form id="baixar-dados" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await requestDataExportCodeAction(); setState(r); if (r.ok) setStep("code"); }); }} noValidate className="max-w-md">
    <ErrorBox id={errId} error={error} />
    <SubmitButton pending={pending} icon={<FileText className="h-4 w-4" aria-hidden />}>Enviar código para baixar</SubmitButton>
  </form>);
  return (<form id="baixar-dados-codigo" method="post" action="/minha-conta/privacidade/baixar" className="max-w-md">
    <ErrorBox id={errId} error={error} />
    <p className="mb-4 text-sm text-st-muted">Enviamos um código para o seu e-mail. Ele vale por 10 minutos, só funciona neste aparelho e serve para um arquivo.</p>
    <Field label="Código de 6 dígitos" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
      onChange={(e) => setCode(onlyDigits(e.target.value))} error={!!error} errId={errId} className={codeCls} />
    <div className="mt-5 grid gap-3 sm:flex">
      <button name="formato" value="txt" disabled={code.length !== 6} className="st-btn st-btn-primary min-h-12 w-full disabled:opacity-60 sm:w-auto"><FileText className="h-4 w-4" aria-hidden />Baixar em texto (.txt)</button>
      <button name="formato" value="json" disabled={code.length !== 6} className="st-btn min-h-12 w-full border border-st-line bg-st-surface text-st-ink hover:bg-st-soft disabled:opacity-60 sm:w-auto"><FileJson className="h-4 w-4" aria-hidden />Baixar em formato aberto (.json)</button>
    </div>
    <button type="button" onClick={() => { setStep("start"); setState(null); setCode(""); }} className="mt-3 inline-flex min-h-10 w-full items-center justify-center text-sm text-st-muted hover:text-st-ink">Não recebeu? Pedir outro código</button>
  </form>);
}

export function EmailChangeForm({ current, pendingTarget }: { current: string; pendingTarget: string | null }) {
  const [step, setStep] = useState<"email" | "code" | "done">(pendingTarget ? "code" : "email");
  const [email, setEmail] = useState(""); const [codes, setCodes] = useState({ currentCode: "", newCode: "" });
  const [state, setState] = useState<PrivacyState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter(); const errId = useId(); const formRef = useFocusError(state);
  const err = state && !state.ok ? state : null;
  const submit = () => start(async () => {
    if (step === "email") {
      const r = await requestEmailChangeAction({ email });
      setState(r);
      if (r.ok) { setStep("code"); setCodes({ currentCode: "", newCode: "" }); router.refresh(); }
      return;
    }
    const r = await confirmEmailChangeAction(codes);
    setState(r);
    if (r.ok) { setStep("done"); router.refresh(); }
  });
  if (step === "done" && state?.ok) return <p role="status" className="inline-flex items-start gap-2 text-sm font-medium"><MailCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{state.message}</p>;
  return (<form id="trocar-email" ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="max-w-md">
    <ErrorBox id={errId} error={err?.error ?? null} />
    {step === "email" ? <>
      <Field label="Novo e-mail" name="novo-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={err?.field === "email"} errId={errId}
        hint="Vamos mandar um código para o e-mail atual e outro para o novo. A troca só acontece com os dois." />
      <SubmitButton pending={pending} disabled={!email.trim()} icon={<MailCheck className="h-4 w-4" aria-hidden />}>Enviar os códigos</SubmitButton>
    </> : <>
      <p className="mb-4 text-sm text-st-muted">Enviamos um código para <span className="font-medium text-st-ink [overflow-wrap:anywhere]">{current}</span> e outro para <span className="font-medium text-st-ink [overflow-wrap:anywhere]">{pendingTarget ?? "o e-mail novo"}</span>. Cada um vale por 10 minutos e só funciona neste aparelho. Se o e-mail novo não puder ser usado, o código dele não chega e a troca não acontece.</p>
      <Field label="Código do e-mail atual" name="codigo-atual" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codes.currentCode}
        onChange={(e) => setCodes({ ...codes, currentCode: onlyDigits(e.target.value) })} error={!!err} errId={errId} className={codeCls} />
      <Field label="Código do e-mail novo" name="codigo-novo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codes.newCode}
        onChange={(e) => setCodes({ ...codes, newCode: onlyDigits(e.target.value) })} error={!!err} errId={errId} className={codeCls} />
      <SubmitButton pending={pending} disabled={codes.currentCode.length !== 6 || codes.newCode.length !== 6}>Trocar e-mail</SubmitButton>
      <button type="button" disabled={pending} onClick={() => { setStep("email"); setState(null); }} className="mt-3 inline-flex min-h-10 w-full items-center justify-center text-sm text-st-muted hover:text-st-ink">Não recebeu? Pedir os códigos de novo</button>
    </>}
    <p className="mt-4 border-t border-st-line pt-4 text-sm text-st-muted">Você entra com o Google? Depois da troca, o e-mail <strong>antigo</strong> não leva mais a esta conta (entrar com ele pelo Google cria uma conta nova, vazia). Use uma conta Google do e-mail novo ou crie uma senha em “Esqueci minha senha”.</p>
  </form>);
}

export function DeleteAccountForm({ pendingDate, word }: { pendingDate: string | null; word: string }) {
  const [step, setStep] = useState<"start" | "code">("start");
  const [v, setV] = useState({ code: "", confirm: "" });
  const [state, setState] = useState<PrivacyState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter(); const errId = useId(); const formRef = useFocusError(state);
  const err = state && !state.ok ? state : null;
  if (pendingDate) {
    const cancel = () => start(async () => { const r = await cancelDeletionAction(); setState(r); router.refresh(); });
    return (<form id="cancelar-exclusao" onSubmit={(e) => { e.preventDefault(); cancel(); }} noValidate>
      <p role="status" className="mb-1 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">A exclusão da sua conta está marcada para <strong>{pendingDate}</strong>. Até lá, tudo continua funcionando.</p>
      <ErrorBox id={errId} error={err?.error ?? null} />
      <SubmitButton pending={pending} icon={<Undo2 className="h-4 w-4" aria-hidden />}>Cancelar a exclusão</SubmitButton>
    </form>);
  }
  const submit = () => start(async () => {
    if (step === "start") {
      const r = await requestDeletionCodeAction();
      setState(r);
      if (r.ok) setStep("code");
      return;
    }
    const r = await confirmDeletionAction(v);
    setState(r);
    if (r.ok) { setV({ code: "", confirm: "" }); router.refresh(); }
  });
  return (<form id="excluir-conta" ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="max-w-md">
    <ErrorBox id={errId} error={err?.error ?? null} />
    {state?.ok && state.message && <p role="status" className="mb-4 text-sm font-medium">{state.message}</p>}
    {step === "start" ? <>
      <SubmitButton danger pending={pending} icon={<Trash2 className="h-4 w-4" aria-hidden />}>Quero excluir minha conta</SubmitButton>
    </> : <>
      <p className="mb-4 text-sm text-st-muted">Enviamos um código para o seu e-mail. Ele vale por 10 minutos e só funciona neste aparelho.</p>
      <Field label="Código de 6 dígitos" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={v.code}
        onChange={(e) => setV({ ...v, code: onlyDigits(e.target.value) })} error={err?.field === "code"} errId={errId} className={codeCls} />
      <Field label={`Para confirmar, digite ${word}`} name="confirmar" autoComplete="off" autoCapitalize="characters" value={v.confirm}
        onChange={(e) => setV({ ...v, confirm: e.target.value.slice(0, 40) })} error={err?.field === "confirm"} errId={errId} />
      <SubmitButton danger pending={pending} disabled={v.code.length !== 6 || !v.confirm} icon={<Trash2 className="h-4 w-4" aria-hidden />}>Excluir minha conta em 7 dias</SubmitButton>
      <button type="button" disabled={pending} onClick={() => { setStep("start"); setState(null); }} className="mt-3 inline-flex min-h-10 w-full items-center justify-center text-sm text-st-muted hover:text-st-ink">Não recebeu? Pedir outro código</button>
    </>}
  </form>);
}
