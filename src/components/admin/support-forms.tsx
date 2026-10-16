"use client";
import { useActionState, useEffect, useId, useState } from "react";
import { Button, inputClass } from "./ui";
import { cn } from "./ui/cn";
import type { SupportFormState } from "@/app/(admin)/admin/atendimento/actions";

/**
 * Formulários do atendimento no painel (Etapa 26; layout 26A.2). Texto CONTROLADO: se a gravação falhar, nada é apagado
 * (o React 19 reseta formulários não controlados depois da action). Chave de idempotência nasce no navegador e só muda
 * depois de sucesso — clique duplo/retry não duplicam. Botões travados enquanto envia; resultado em aria-live.
 * "Enviar e resolver" é o 2º botão (name/value do submitter) — secundário; o servidor exige `support.manage` para resolver.
 */
function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function useComposer(action: (p: SupportFormState, fd: FormData) => Promise<SupportFormState>) {
  const [state, run, pending] = useActionState<SupportFormState, FormData>(action, {});
  const [text, setText] = useState(""); const [key, setKey] = useState(newKey);
  useEffect(() => { if (state.ok) { setText(""); setKey(newKey()); } }, [state.ok, state.at]);
  return { state, run, pending, text, setText, key };
}

const Result = ({ state }: { state: SupportFormState }) => (<div aria-live="polite" className="empty:hidden">
  {state.error ? <p role="alert" className="rounded-lg border border-ad-danger/25 bg-ad-danger-bg px-3 py-2 text-sm text-ad-danger">{state.error}</p>
    : state.info ? <p role="status" className="rounded-lg border border-ad-success/25 bg-ad-success-bg px-3 py-2 text-sm text-ad-success">{state.info}</p> : null}</div>);

export function StaffReplyForm({ action, caseId, number, canResolve, max }: { action: (p: SupportFormState, fd: FormData) => Promise<SupportFormState>; caseId: string; number: string; canResolve: boolean; max: number }) {
  const c = useComposer(action); const id = useId();
  const empty = c.text.trim().length < 2;
  return (<form action={c.run} className="grid gap-2">
    <input type="hidden" name="caseId" value={caseId} /><input type="hidden" name="number" value={number} /><input type="hidden" name="k" value={c.key} />
    <label htmlFor={`${id}-t`} className="text-sm font-medium">Resposta ao cliente <span className="font-normal text-ad-muted">(o cliente vê nesta conversa; o aviso por e-mail segue o limite de avisos — nem toda resposta gera um e-mail)</span></label>
    <textarea id={`${id}-t`} name="message" rows={4} maxLength={max} value={c.text} onChange={(e) => c.setText(e.target.value)} required placeholder="Escreva a resposta…"
      className={cn(inputClass, "h-auto min-h-28 py-2.5 sm:h-auto")} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-ad-muted">Ao enviar, a conversa passa para “Aguardando cliente”.</p>
      <p className="text-xs tabular-nums text-ad-muted">{c.text.length}/{max}</p>
    </div>
    <Result state={c.state} />
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={c.pending || empty}>{c.pending ? "Enviando…" : "Enviar resposta"}</Button>
      {canResolve && <Button type="submit" name="resolve" value="1" variant="ghost" disabled={c.pending || empty}>Enviar e resolver</Button>}
    </div>
  </form>);
}

/** "Falar com o cliente" na tela da entidade: primeira mensagem (abre a conversa) ou as seguintes. Mesmo cuidado com o texto e a chave. */
export function StaffConversationForm({ action, kind, entityId, first, max }: { action: (p: SupportFormState, fd: FormData) => Promise<SupportFormState>; kind: "quote" | "order" | "after_sales"; entityId: string; first: boolean; max: number }) {
  const c = useComposer(action); const id = useId();
  const empty = c.text.trim().length < 2;
  return (<form action={c.run} className="grid gap-2" data-testid="falar-com-cliente-form">
    <input type="hidden" name="kind" value={kind} /><input type="hidden" name="entityId" value={entityId} /><input type="hidden" name="k" value={c.key} />
    <label htmlFor={`${id}-m`} className="text-sm font-medium">{first ? "Mensagem para o cliente" : "Nova mensagem para o cliente"}</label>
    <textarea id={`${id}-m`} name="message" rows={4} maxLength={max} value={c.text} onChange={(e) => c.setText(e.target.value)} required
      placeholder={first ? "Ex.: Para fechar o orçamento, precisamos do modelo exato do painel. Pode mandar uma foto da etiqueta?" : "Escreva a mensagem…"}
      className={cn(inputClass, "h-auto min-h-28 py-2.5 sm:h-auto")} />
    <p className="text-right text-xs tabular-nums text-ad-muted">{c.text.length}/{max}</p>
    <Result state={c.state} />
    <div><Button type="submit" disabled={c.pending || empty}>{c.pending ? "Enviando…" : first ? "Enviar e abrir a conversa" : "Enviar mensagem"}</Button></div>
  </form>);
}

export function InternalNoteForm({ action, caseId, number, max }: { action: (p: SupportFormState, fd: FormData) => Promise<SupportFormState>; caseId: string; number: string; max: number }) {
  const c = useComposer(action); const id = useId();
  return (<form action={c.run} className="grid gap-2">
    <input type="hidden" name="caseId" value={caseId} /><input type="hidden" name="number" value={number} /><input type="hidden" name="k" value={c.key} />
    <label htmlFor={`${id}-n`} className="text-sm font-medium">Nova nota interna <span className="font-normal text-ad-muted">(nunca aparece para o cliente)</span></label>
    <textarea id={`${id}-n`} name="note" rows={3} maxLength={max} value={c.text} onChange={(e) => c.setText(e.target.value)} required
      className={cn(inputClass, "h-auto border-ad-warning/40 bg-ad-warning-bg/40 py-2 sm:h-auto")} />
    <Result state={c.state} />
    <div><Button type="submit" size="sm" variant="secondary" disabled={c.pending || c.text.trim().length < 2}>{c.pending ? "Salvando…" : "Salvar nota interna"}</Button></div>
  </form>);
}
