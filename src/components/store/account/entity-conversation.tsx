import { MessageSquare, ShieldCheck } from "lucide-react";
import { STAFF_CONVERSATION_SAFETY_NOTE } from "@/modules/support/support-model";
import { ReplyToEntity } from "./support-ui";
import { brand } from "@config/brand-text";

type Conv = { caseNumber: string; statusLabel: string; hasOlder: boolean; maxChars: number;
  messages: { id: string; author: "customer" | "staff" | "system"; authorLabel: string; body: string; at: Date }[] };
const fmt = (d: Date) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/**
 * "Falar com o cliente" — bloco "Conversa com a loja" na página do pedido e na consulta do orçamento. Só aparece quando a equipe
 * abriu uma conversa sobre ESTA entidade e quem está na página tem o acesso dela (conferido no servidor antes de chegar aqui).
 * Texto simples (React escapa); a equipe aparece como "Equipe Infinity".
 */
export function EntityConversation({ conv, endpoint, fields, kind, number, afterSales, anchor = "conversa" }: { conv: Conv; endpoint: string; fields: Record<string, string>;
  kind: "order" | "quote"; number: string;
  /** parte 2: conversa sobre uma SOLICITAÇÃO de pós-venda deste pedido ("cancelamento" / "devolução") */
  afterSales?: string;
  /** id da âncora (vários blocos na mesma página não repetem id) */
  anchor?: string }) {
  const word = kind === "order" ? "pedido" : "orçamento";
  return (<section id={anchor} aria-labelledby={`${anchor}-t`} className="mt-4 scroll-mt-24 rounded-2xl border border-st-line-strong bg-st-surface p-5 text-sm" data-testid={afterSales ? "conversa-loja-pos-venda" : "conversa-loja"}>
    <h2 id={`${anchor}-t`} className="flex items-center gap-2 text-lg font-semibold"><MessageSquare className="h-5 w-5" aria-hidden />{afterSales ? `Conversa com a loja — solicitação de ${afterSales}` : "Conversa com a loja"}</h2>
    <p className="mt-1 text-st-muted">{afterSales
      ? <>A equipe {brand.name} tem uma mensagem sobre a sua solicitação de {afterSales} do pedido nº {number}. Responda por aqui — a conversa não muda nada sozinha na solicitação.</>
      : <>A equipe {brand.name} tem uma mensagem sobre o {word} nº {number}. Responda por aqui — a conversa não muda nada sozinha no {word}.</>}</p>
    {/* M-3 (revisão do PR #62): aviso fixo de segurança — o texto da equipe aparece numa página legítima da loja */}
    <p role="note" className="mt-3 flex items-start gap-2 rounded-xl border border-st-line bg-st-soft px-3 py-2 text-xs" data-testid="conversa-seguranca"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{STAFF_CONVERSATION_SAFETY_NOTE}</p>
    <ol className="mt-4 grid gap-2.5" aria-label="Mensagens">{conv.messages.map((m) => (
      <li key={m.id} className={`rounded-xl border px-3.5 py-2.5 ${m.author === "customer" ? "ml-auto max-w-[92%] border-st-line bg-st-soft" : m.author === "system" ? "border-dashed border-st-line text-st-muted" : "max-w-[92%] border-st-line-strong bg-st-surface"}`}>
        <p className="text-xs text-st-muted"><span className="font-semibold text-st-ink">{m.authorLabel}</span> · {fmt(m.at)}</p>
        <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p></li>))}</ol>
    {conv.hasOlder && <p className="mt-2 text-xs text-st-muted">Mostrando as mensagens mais recentes.</p>}
    <div className="mt-4 border-t border-st-line pt-4"><ReplyToEntity endpoint={endpoint} fields={fields} maxChars={conv.maxChars} /></div>
  </section>);
}
