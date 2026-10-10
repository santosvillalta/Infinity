/**
 * R-38 (2ª revisão) — qual PAGAMENTO representa o pedido para o CLIENTE (página do pedido, Minha Conta). Função pura sobre o
 * que o chamador carregou (sem Prisma aqui):
 *   1. pedido com identidade gravada → o pagamento que o LIQUIDOU (nunca a cobrança adicional mais recente, devolvida ou não);
 *   2. pedido ainda aguardando pagamento (ou cancelado sem nunca ter sido liquidado) → a tentativa mais recente;
 *   3. legado sem identidade → só um candidato inequívoco (aprovado aqui, fora cobrança adicional/pedido cancelado);
 *      ambíguo → nenhum (nada é escolhido por data).
 */
export const CUSTOMER_PAYMENT_SELECT = {
  id: true, status: true, createdAt: true,
  exceptions: { select: { kind: true, detail: true } },
} as const;

type Row = { id: string; status: string; createdAt: Date; exceptions: { kind: string; detail: unknown }[] };
const isAdditional = (p: Row) => p.exceptions.some((e) => e.kind === "paid_on_cancelled_order"
  || (e.kind === "unmatched_provider_payment" && (e.detail as { reason?: string } | null)?.reason === "order_already_paid"));

export function customerFacingPayment<T extends Row>(o: { status: string; settledPaymentId: string | null; payments: T[] }): T | null {
  if (o.settledPaymentId) return o.payments.find((p) => p.id === o.settledPaymentId) ?? null;
  if (o.status === "awaiting_payment" || o.status === "cancelled") return [...o.payments].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
  const c = o.payments.filter((p) => ["approved", "partially_refunded", "refunded", "chargeback"].includes(p.status) && !isAdditional(p));
  return c.length === 1 ? c[0] : null;
}

/**
 * R-38 (4ª revisão) — o INSTRUMENTO de pagamento (QR/código do Pix, boleto) só vale enquanto a cobrança está PAGÁVEL:
 * criada (ou sem registro de criação, legado) e ainda pendente/em análise. Estornada, contestada, aprovada, recusada,
 * cancelada ou parcialmente estornada = instrumento encerrado (nunca é mostrado, mesmo com o pedido aguardando pagamento).
 */
export const PAYABLE_PAYMENT_STATUSES = ["pending", "in_analysis"] as const;
export function isPayableInstrument(p: { status: string; creationStatus?: string | null }) {
  return (PAYABLE_PAYMENT_STATUSES as readonly string[]).includes(p.status) && (p.creationStatus == null || p.creationStatus === "created");
}
