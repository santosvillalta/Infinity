import { Button } from "@/components/admin/ui";
import { formatBRL } from "@/lib/money";
import { brand } from "@config/brand-text";

/**
 * A-10: estornos que o Mercado Pago informou e que não foram feitos pela Infinity (painel do Mercado Pago). Uma linha por
 * estorno, vinda da leitura automática (job/notificação). O comentário (motivo) é opcional, auditado e não muda valores.
 */
export type ObservedRefund = { id: string; providerRefundId: string; amountCents: number; status: string; firstSeenAt: Date; note: string | null; noteAt: Date | null };
const STATUS: Record<string, string> = { approved: "concluído", in_process: "em processamento", rejected: "recusado", cancelled: "cancelado", unrecognized: "situação não reconhecida" };
const fmt = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

export function ObservedRefunds({ items, canEdit, noteAction, back }: { items: ObservedRefund[]; canEdit: boolean; noteAction: (fd: FormData) => Promise<void>; back: string }) {
  if (!items.length) return null;
  return (
    <ul className="mt-3 space-y-2 text-sm" aria-label="Estornos feitos no Mercado Pago">
      {items.map((x) => (
        <li key={x.id} className="rounded-md border border-slate-200 p-3 dark:border-slate-700" data-observed-refund={x.status}>
          <p><b>Estorno de {formatBRL(x.amountCents)} feito no Mercado Pago</b> · {STATUS[x.status] ?? x.status}</p>
          <p className="mt-0.5 text-xs text-slate-500">Identificação no Mercado Pago: <span className="font-mono">{x.providerRefundId}</span> · visto {brand.by} em {fmt(x.firstSeenAt)}</p>
          {x.note && <p className="mt-1 text-xs"><span className="font-medium">Motivo:</span> {x.note} <span className="text-slate-500">({fmt(x.noteAt)})</span></p>}
          {canEdit && <details className="mt-2">
            <summary className="min-h-11 cursor-pointer py-2 text-xs font-medium sm:min-h-9">{x.note ? "Editar motivo" : "Adicionar motivo (opcional)"}</summary>
            <form action={noteAction} className="mt-1 grid gap-2">
              <input type="hidden" name="observationId" value={x.id} /><input type="hidden" name="back" value={back} />
              <label className="grid gap-1 text-xs">Motivo do estorno (só para a equipe; não altera valores)
                <textarea name="note" maxLength={500} rows={2} defaultValue={x.note ?? ""} className="rounded-md border border-slate-300 p-2 text-sm" /></label>
              <Button type="submit" size="sm" variant="secondary" className="min-h-11 justify-self-start sm:min-h-9">Salvar motivo</Button>
            </form>
          </details>}
        </li>
      ))}
    </ul>
  );
}
/** Orientação no lugar de qualquer ação de estorno para pagamento do Checkout Pro (A-10). */
export function CheckoutProRefundNotice({ cancellation = false }: { cancellation?: boolean }) {
  return (
    <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-100" data-checkout-pro-refund-notice>
      <p><b>Estorne no painel do Mercado Pago; {brand.the} atualiza {brand.alone}.</b> Pagamento do Checkout Pro não tem estorno {brand.by}. Cada estorno que o Mercado Pago informar aparece em “Estornos feitos no Mercado Pago”.</p>
      {cancellation && <p className="mt-1 text-xs">Cancelamento: estorne o valor total no painel do Mercado Pago. Quando o pedido aparecer aqui como estornado, conclua esta solicitação (situação “Concluída”).
        <b> Comportamento simulado em teste — ainda NÃO provado com o Mercado Pago real</b> (estorno total externo e notificação de estorno pendentes da homologação).</p>}
    </div>
  );
}
