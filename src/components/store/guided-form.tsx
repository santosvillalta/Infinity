"use client";
import { cloneElement, useId } from "react";
import { ArrowLeft, ArrowRight, Check, Pencil } from "lucide-react";

/**
 * Peças dos fluxos guiados da loja (manutenção e orçamento): etapas, campo com rótulo/dica/erro associados,
 * navegação Voltar/Continuar e linha de revisão com "Alterar". Mesmo visual nos dois fluxos; cada fluxo tem suas perguntas.
 */
export const FIELD = "mt-1.5 h-12 scroll-mt-40 scroll-mb-8 w-full rounded-xl border border-st-line bg-st-surface px-3.5 text-[0.95rem] outline-none transition-colors placeholder:text-st-muted focus:border-st-ink aria-[invalid=true]:border-amber-600";
export const TEXTAREA = "mt-1.5 w-full scroll-mt-40 scroll-mb-8 rounded-xl border border-st-line bg-st-surface px-3.5 py-3 text-[0.95rem] outline-none transition-colors placeholder:text-st-muted focus:border-st-ink";
export const STEP_TITLE = "text-2xl font-semibold tracking-tight outline-none sm:text-[1.75rem]";
export const ALERT_BOX = "rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200";
/** Aviso curto junto do botão de enviar quando há campos com erro. */
export const FIELDS_NOTICE = "Confira os campos destacados acima.";

/**
 * Erro ao enviar (bug da demonstração no /manutencao: o erro aparecia fora da tela de quem estava no botão): leva a pessoa
 * até ele — o 1º campo inválido (`aria-invalid`) ou, sem campo, o aviso geral (`data-form-error`). Rola até o centro da
 * tela e põe o foco (o leitor de tela lê o erro associado). Chamar DEPOIS de renderizado (efeito), não no clique.
 */
export function revealFirstError(root: ParentNode | null | undefined): HTMLElement | null {
  const el = root?.querySelector<HTMLElement>("[aria-invalid='true']") ?? root?.querySelector<HTMLElement>("[data-form-error]") ?? null;
  if (!el) return null;
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  el.focus({ preventScroll: true });
  return el;
}

/** Junto do botão de enviar: o erro geral (alerta que recebe o foco) ou, com campos inválidos, o aviso curto. */
export function SubmitFeedback({ error, fieldsInvalid, className = "" }: { error: string | null; fieldsInvalid: boolean; className?: string }) {
  if (error) return <p role="alert" tabIndex={-1} data-form-error className={`${ALERT_BOX} scroll-mt-40 outline-none ${className}`}>{error}</p>;
  if (fieldsInvalid) return <p className={`text-sm font-medium text-amber-700 dark:text-amber-300 ${className}`}>{FIELDS_NOTICE}</p>;
  return null;
}

/** Etapas: a atual, as já visitadas (clicáveis) e as futuras (desabilitadas). */
export function StepProgress({ steps, step, visited, onGo, label, locked }: { steps: readonly { n: number; label: string }[]; step: number; visited: number; onGo: (n: number) => void; label: string; locked?: boolean }) {
  return (<ol aria-label={label} className="mb-8 grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
    {steps.map((s) => { const cur = s.n === step; const reach = s.n <= visited && !cur && !locked;
      return (<li key={s.n}><button type="button" disabled={!reach} onClick={() => reach && onGo(s.n)} aria-current={cur ? "step" : undefined}
        className={`flex w-full flex-col items-start gap-1.5 rounded-xl border-t-[3px] pt-2 text-left text-xs transition-colors sm:text-sm ${cur ? "border-st-ink font-semibold" : s.n < step || reach ? "border-[var(--st-g-ui)] text-st-ink" : "border-st-line text-st-muted"} ${reach ? "cursor-pointer hover:text-st-ink" : ""}`}>
        <span className="tabular-nums text-st-muted">Etapa {s.n}</span><span className="leading-tight">{s.label}{s.n < visited && !cur && <Check className="ml-1 inline h-3.5 w-3.5" aria-label="(concluída)" />}</span></button></li>); })}
  </ol>);
}

export function StepNav({ back, next, skip, nextLabel = "Continuar" }: { back: () => void; next: () => void; skip?: string; nextLabel?: string }) {
  return (<div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
    <button type="button" onClick={back} className="st-btn text-st-ink hover:bg-st-soft"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar</button>
    <button type="button" onClick={next} className="st-btn st-btn-primary w-full sm:w-auto">{skip ?? nextLabel}<ArrowRight className="st-shift h-4 w-4" aria-hidden /></button>
  </div>);
}

export function Field({ label, optional, hint, error, className, children }: { label: string; optional?: boolean; hint?: string; error?: string; className?: string; children: React.ReactElement<React.InputHTMLAttributes<HTMLInputElement>> }) {
  const id = useId(); const errId = `${id}-e`; const hintId = `${id}-h`;
  // erro e dica ficam associados ao campo (leitor de tela anuncia junto com o rótulo)
  const child = cloneElement(children, { id, "aria-invalid": error ? true : undefined, "aria-describedby": [hint ? hintId : "", error ? errId : ""].filter(Boolean).join(" ") || undefined });
  return (<div className={className}><label htmlFor={id} className="block text-sm font-medium">{label}{optional && <span className="font-normal text-st-muted"> (opcional)</span>}</label>{child}
    {hint && <p id={hintId} className="mt-1 text-xs text-st-muted">{hint}</p>}
    {error && <p id={errId} className="mt-1 text-sm text-amber-700 dark:text-amber-300">{error}</p>}</div>);
}

export function ReviewRow({ title, edit, editLabel, disabled, children }: { title: string; edit: () => void; editLabel?: string; disabled?: boolean; children: React.ReactNode }) {
  return (<div className="grid gap-1 border-t border-st-line pt-3 first:border-t-0 first:pt-0">
    <div className="flex items-center justify-between gap-3"><dt className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{title}</dt>
      <button type="button" onClick={edit} disabled={disabled} aria-label={editLabel} className="inline-flex min-h-10 items-center gap-1 text-sm text-st-muted hover:text-st-ink disabled:opacity-50"><Pencil className="h-3.5 w-3.5" aria-hidden />Alterar</button></div>
    <dd className="min-w-0 break-words">{children}</dd></div>);
}
