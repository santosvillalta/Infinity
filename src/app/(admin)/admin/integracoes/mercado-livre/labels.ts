/** Rótulos em português das situações do Mercado Livre (anúncios e pedidos — MERCADO_LIVRE_INTEGRACAO.md §4.4, §4.5, §4.8). */
type Tone = "neutral" | "success" | "warning" | "danger" | "info";

export const ML_STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: "Ativo", tone: "success" }, paused: { label: "Pausado", tone: "warning" }, closed: { label: "Encerrado", tone: "neutral" },
  under_review: { label: "Em revisão no ML", tone: "warning" }, inactive: { label: "Inativo", tone: "neutral" },
};

export const ML_ORDER_STATUS: Record<string, { label: string; tone: Tone }> = {
  paid: { label: "Pago", tone: "success" }, confirmed: { label: "Confirmado (sem pagamento)", tone: "warning" },
  payment_required: { label: "Aguardando pagamento", tone: "warning" }, payment_in_process: { label: "Pagamento em análise", tone: "warning" },
  partially_paid: { label: "Pago em parte", tone: "warning" }, partially_refunded: { label: "Estornado em parte", tone: "warning" },
  pending_cancel: { label: "Cancelando", tone: "warning" }, cancelled: { label: "Cancelado", tone: "danger" }, invalid: { label: "Inválido", tone: "neutral" },
};

/** Tipo de envio do anúncio; Full = estoque no armazém do ML (não é estoque da loja — §7.4). */
export function mlLogistic(t: string | null | undefined): { label: string; full: boolean } | null {
  if (!t) return null;
  if (t === "fulfillment") return { label: "Full", full: true };
  if (t === "self_service") return { label: "Flex", full: false };
  if (["drop_off", "xd_drop_off", "cross_docking"].includes(t)) return { label: "Mercado Envios", full: false };
  return { label: t, full: false };
}
