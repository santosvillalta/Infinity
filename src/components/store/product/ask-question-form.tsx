"use client";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Eye, Loader2, Lock } from "lucide-react";
import { askQuestionAction, type AskQuestionState } from "@/app/(storefront)/p/[slug]/actions";

/** UUID v4 com getRandomValues (existe também fora de HTTPS). Só chave de idempotência — não é segredo. */
function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * "Pergunte para a Infinity" (PR 2). Só com a conta; sem conta, o caminho para entrar e VOLTAR à página. A chave de idempotência nasce
 * ao abrir e só muda depois de um envio bem-sucedido (clique duplo / resposta perdida = a mesma pergunta). Erro junto ao botão, texto
 * mantido; sucesso diz quando a pergunta aparece. Nada por hover.
 */
export function AskQuestionForm({ productSlug, loggedIn, min, max }: { productSlug: string; loggedIn: boolean; min: number; max: number }) {
  const id = useId();
  const [state, action, pending] = useActionState<AskQuestionState, FormData>(askQuestionAction, {});
  const [text, setText] = useState(""); const [key, setKey] = useState(newKey);
  const done = useRef<number | undefined>(undefined);
  useEffect(() => { if (state.ok && state.key !== done.current) { done.current = state.key; setText(""); setKey(newKey()); } }, [state]);
  const login = `/entrar?voltar=${encodeURIComponent(`/p/${productSlug}`)}`;
  return (<form action={action} className="grid gap-2.5 rounded-[1.25rem] border border-st-line bg-st-surface p-5" aria-labelledby={`${id}-t`}>
    <h3 id={`${id}-t`} className="text-[1.05rem] font-semibold">Pergunte para a Infinity</h3>
    <input type="hidden" name="productSlug" value={productSlug} /><input type="hidden" name="createKey" value={key} />
    <label htmlFor={`${id}-q`} className="text-sm font-medium">Sua pergunta</label>
    <textarea id={`${id}-q`} name="body" value={text} onChange={(e) => setText(e.target.value.slice(0, max))} rows={4} maxLength={max} disabled={!loggedIn || pending}
      aria-invalid={state.error ? true : undefined} aria-describedby={`${id}-h ${id}-m`} placeholder="Ex.: Serve no controlador do meu painel P5?"
      className="w-full rounded-xl border border-st-line-strong bg-st-bg px-3.5 py-3 text-base outline-none focus:border-st-ink disabled:opacity-60 sm:text-[0.95rem]" />
    <p id={`${id}-h`} className="flex justify-between gap-2 text-xs text-st-muted"><span>De {min} a {max} caracteres</span><span className="tabular-nums">{text.length}/{max}</span></p>
    <p className="flex gap-2 text-sm text-st-muted"><Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />A pergunta fica pública, sem o seu nome. Não escreva telefone, e-mail nem endereço.</p>
    <div id={`${id}-m`} aria-live="polite" className="empty:hidden">
      {state.error && <p role="alert" className="flex gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{state.error}</p>}
      {state.ok && !text && <p role="status" className="flex gap-2 rounded-xl bg-[color-mix(in_srgb,var(--st-g)_12%,transparent)] px-3.5 py-2.5 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Recebemos sua pergunta. Ela aparece aqui quando a Infinity responder, e avisamos você por e-mail.</p>}
    </div>
    {loggedIn
      ? <button type="submit" disabled={pending || text.trim().length < min} className="st-btn st-btn-primary min-h-12 w-full disabled:opacity-60">
          {pending && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}{pending ? "Enviando…" : "Enviar pergunta"}</button>
      : <Link href={login} className="st-btn st-btn-primary min-h-12 w-full">Entrar para perguntar</Link>}
    <p className="flex gap-2 text-xs text-st-muted"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{loggedIn ? "Você pode apagar a sua pergunta quando quiser, em \"Perguntas\" na sua conta." : "É preciso entrar na sua conta para perguntar."}</p>
  </form>);
}
