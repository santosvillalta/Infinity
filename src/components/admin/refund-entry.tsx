import { Button, Feedback } from "@/components/admin/ui";
import { formatBRL } from "@/lib/money";
import { REFUND_STATUS_LABEL, refundCodeLabel } from "@config/returns";

/**
 * Um estorno do ledger no painel (26C.3). `unknown`/`processing` do gateway NUNCA aparecem como "falhou": mostram o que se sabe
 * (valor, horário, identificador, última e próxima verificação) e a ÚNICA ação segura — verificar no meio de pagamento, que
 * só CONSULTA. Não existe "tentar estorno de novo" enquanto o resultado é desconhecido.
 */
export type RefundEntryData = {
  id: string; amountCents: number; status: string; mode: string; reason: string; returnCaseId: string | null; createdAt: Date; completedAt: Date | null;
  failureCode: string | null; providerRefundId: string | null; lastReconciledAt: Date | null; nextReconcileAt: Date | null; lastReconcileCode: string | null;
};
const fmt = (d: Date | null | undefined) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

export function RefundEntry({ x, canVerify, verifyAction, back, children }: {
  x: RefundEntryData; canVerify: boolean; verifyAction: (fd: FormData) => Promise<void>; back: string; children?: React.ReactNode;
}) {
  const unresolved = x.mode === "gateway" && (x.status === "unknown" || x.status === "processing");
  const why = refundCodeLabel(x.status === "failed" ? x.failureCode : x.lastReconcileCode ?? x.failureCode);
  return (
    <li className="space-y-1" data-refund-status={x.status}>
      <div className="flex flex-wrap items-center gap-2">
        <span>{fmt(x.createdAt)} — {formatBRL(x.amountCents)} · <b>{REFUND_STATUS_LABEL[x.status]?.admin ?? x.status}</b>
          {x.returnCaseId ? " · devolução" : x.reason === "cancellation" ? " · cancelamento" : ""}{x.status === "failed" && why ? ` (${why})` : ""}</span>
        {children}
      </div>
      {unresolved && (
        <Feedback kind="warning" className="mb-0">
          <p><b>{x.status === "unknown" ? "Não faça outro estorno." : "Aguardando o meio de pagamento."}</b>{" "}
            {x.status === "unknown"
              ? "A Infinity está verificando se o Mercado Pago processou esta devolução. O valor fica reservado até a confirmação."
              : "O estorno foi enviado e ainda não tem resultado final. O valor fica reservado."}</p>
          <p className="mt-1 text-xs">
            {why ? <>Situação: {why}. </> : null}
            {x.providerRefundId ? <>Identificador no meio de pagamento: <span className="font-mono">{x.providerRefundId}</span>. </> : null}
            Última verificação: {fmt(x.lastReconciledAt)} · próxima automática: {x.nextReconcileAt ? fmt(x.nextReconcileAt) : "manual"}
          </p>
          {canVerify && <form action={verifyAction} className="mt-2"><input type="hidden" name="refundId" value={x.id} /><input type="hidden" name="back" value={back} />
            <Button type="submit" size="sm" variant="secondary" className="min-h-11 sm:min-h-9">Verificar situação no Mercado Pago</Button></form>}
        </Feedback>
      )}
    </li>
  );
}
