"use client";
import { useActionState, useId, useState } from "react";
import { AlertTriangle, CheckCircle2, Eye, Loader2, Star } from "lucide-react";
import { saveReviewAction, type ReviewFormState } from "@/app/(storefront)/minha-conta/avaliacoes/actions";
import { useKeepForm } from "../../use-keep-form";
import { brand } from "@config/brand-text";

/** UUID v4 com getRandomValues (existe também fora de HTTPS). Só chave de idempotência — não é segredo. */
function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Formulário da avaliação (PR 3). Nota = 5 botões de RÁDIO com número e texto ("4 · Bom") — teclado (setas) e leitor de tela; nada por
 * hover. Texto opcional; nome: "Marcos T." ou "Cliente da Infinity" (D-9). Erro junto ao botão; o que a pessoa escreveu fica.
 */
export function ReviewForm({ productSlug, number, version, initial, labels, nameExample, max, token, action: submit }: {
  productSlug: string; number?: string; version?: number; initial?: { rating: number; body: string; anonymous: boolean }; labels: readonly string[]; nameExample: string; max: number;
  /** R-218: avaliar pelo LINK do e-mail (sem conta): o token vai junto e a ação própria não usa sessão */
  token?: string; action?: (state: ReviewFormState, fd: FormData) => Promise<ReviewFormState> }) {
  const id = useId();
  const [state, action, pending] = useActionState<ReviewFormState, FormData>(submit ?? saveReviewAction, {});
  const form = useKeepForm(!!state.error);
  const [rating, setRating] = useState(initial?.rating ?? 0); const [text, setText] = useState(initial?.body ?? ""); const [key] = useState(newKey);
  if (state.done) return (<div role="status" className="grid gap-3 rounded-xl bg-st-soft p-4 text-[0.95rem]"><p className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden />Avaliação publicada. Obrigado!</p>
    <p className="text-st-muted">Ela já aparece na página do produto.</p>
    <div><a href={`/p/${productSlug}#avaliacoes`} className="st-btn st-btn-secondary min-h-12">Ver o produto</a></div></div>);
  return (<form ref={form} action={action} className="grid gap-5">
    {token && <input type="hidden" name="token" value={token} />}
    <input type="hidden" name="productSlug" value={productSlug} /><input type="hidden" name="createKey" value={key} />
    {number && <><input type="hidden" name="number" value={number} /><input type="hidden" name="version" value={version} /></>}
    <fieldset>
      <legend className="mb-2 font-semibold">Sua nota</legend>
      <div className="grid grid-cols-5 gap-1.5 sm:max-w-md">{labels.map((l, i) => { const n = i + 1; const on = rating === n; return (
        <label key={n} className={`flex min-h-[4.5rem] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1 text-center text-xs leading-tight ${on ? "border-st-ink bg-st-soft font-semibold text-st-ink" : "border-st-line text-st-muted"} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-st-ink`}>
          <input type="radio" name="rating" value={n} checked={on} onChange={() => setRating(n)} required className="sr-only" />
          <Star aria-hidden className={`h-7 w-7 ${n <= rating ? "fill-amber-500 text-amber-600 dark:fill-amber-400 dark:text-amber-400" : "fill-st-line-strong text-st-line-strong"}`} strokeWidth={1.5} />
          <span><b className="block text-sm">{n}</b>{l}</span></label>); })}</div>
    </fieldset>
    <div>
      <label htmlFor={`${id}-t`} className="font-semibold">Conte como foi <span className="font-normal text-st-muted">(opcional)</span></label>
      <textarea id={`${id}-t`} name="body" value={text} onChange={(e) => setText(e.target.value.slice(0, max))} rows={5} maxLength={max} aria-describedby={`${id}-h`}
        placeholder="O que achou do produto? Chegou bem? Funcionou no seu painel?" className="mt-1.5 w-full rounded-xl border border-st-line-strong bg-st-bg px-3.5 py-3 text-base outline-none focus:border-st-ink sm:text-[0.95rem]" />
      <p id={`${id}-h`} className="mt-1 flex justify-between gap-2 text-xs text-st-muted"><span>Não escreva telefone, e-mail nem endereço.</span><span className="tabular-nums">{text.length}/{max.toLocaleString("pt-BR")}</span></p>
    </div>
    <fieldset className="grid gap-2">
      <legend className="mb-1 font-semibold">Como seu nome aparece</legend>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-st-line px-3.5 text-[0.95rem]"><input type="radio" name="anonymous" value="0" defaultChecked={!initial?.anonymous} className="h-4 w-4" />{nameExample} <span className="text-st-muted">(primeiro nome e inicial)</span></label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-st-line px-3.5 text-[0.95rem]"><input type="radio" name="anonymous" value="1" defaultChecked={initial?.anonymous} className="h-4 w-4" />Cliente {brand.of} <span className="text-st-muted">(sem nome)</span></label>
    </fieldset>
    <p className="flex gap-2.5 rounded-xl bg-st-soft px-3.5 py-3 text-sm leading-relaxed text-st-muted"><Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      Sua avaliação fica pública, com o selo &quot;Compra verificada&quot;. {token ? "Para apagar depois, peça pelo Atendimento a exclusão dos seus dados." : "Você pode editar ou apagar quando quiser."} {brand.The} pode responder, mas não apaga avaliação por ser negativa.</p>
    <div aria-live="polite" className="empty:hidden">{state.error && <p role="alert" className="flex gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{state.error}</p>}</div>
    <button type="submit" disabled={pending || rating === 0} className="st-btn st-btn-primary min-h-12 w-full disabled:opacity-60 sm:w-auto">
      {pending && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}{pending ? "Salvando…" : number ? "Salvar avaliação" : "Publicar avaliação"}</button>
  </form>);
}
