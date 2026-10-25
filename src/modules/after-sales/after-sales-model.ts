/**
 * Regras PURAS de pós-venda (24B.3) — elegibilidade e apresentação. Mesma função para a tela e para o servidor
 * (que reavalia dentro da transação com o pedido travado). Não inventa política: só diz QUANDO dá para PEDIR.
 *  - cancelamento: pedido ainda não saiu (aguardando pagamento, pago ou em preparação, e sem envio postado);
 *  - devolução: pedido entregue, ou A CAMINHO (R-103: desistência pelo site antes da entrega, `beforeDelivery`). Qualquer prazo é
 *    informativo — a decisão é de uma pessoa, na análise.
 */
import { ACTIVE_AFTER_SALES, afterSalesConfig, STATUS_PUBLIC, TRACKING_LINKS, TYPE_LABEL, WITHDRAW_IN_TRANSIT, type AfterSalesStatus, type AfterSalesType } from "@config/after-sales";
import { toCivilDate } from "@/lib/dates";

export type EligibilityInput = {
  status: "awaiting_payment" | "paid" | "preparing" | "shipped" | "delivered" | "cancelled" | "refunded";
  shipmentStatus: string | null; deliveredAt: Date | null;
  active: { type: string; status: string }[];
};
/** `beforeDelivery` (R-103): devolução pedida com o pedido a caminho — a tela mostra "Desistir da compra". */
export type Eligibility = { allowed: boolean; reason: string | null; note?: string; beforeDelivery?: boolean };

const NOT_SHIPPED = ["pending", "label_created"];
/** Envio que não chega ao cliente (devolvido ao remetente, extraviado): o atendimento cuida — sem desistência pelo site. */
const NOT_ARRIVING = ["returned", "lost"];
/** Pedido em andamento (pago, em preparação ou enviado): estornado, cancelado ou não pago nunca está "a caminho" (revisão do PR #48, M-1). */
const IN_PROGRESS = ["paid", "preparing", "shipped"];
/** R-103: a caminho = postado/em trânsito (ou pedido "enviado"), pedido em andamento, ainda não entregue e não perdido. */
const inTransit = (o: EligibilityInput) => IN_PROGRESS.includes(o.status) && o.shipmentStatus !== "delivered" && !NOT_ARRIVING.includes(o.shipmentStatus ?? "")
  && (o.status === "shipped" || (!!o.shipmentStatus && !NOT_SHIPPED.includes(o.shipmentStatus)));

export function canRequest(type: AfterSalesType, o: EligibilityInput, now = new Date()): Eligibility {
  if (o.active.some((a) => a.type === type && (ACTIVE_AFTER_SALES as readonly string[]).includes(a.status)))
    return { allowed: false, reason: `Já existe uma solicitação de ${TYPE_LABEL[type].toLowerCase()} em andamento para este pedido.` };
  if (type === "cancel") {
    if (inTransit(o)) return { allowed: false, reason: WITHDRAW_IN_TRANSIT.cancelPosted };
    if (!["awaiting_payment", "paid", "preparing"].includes(o.status)) return { allowed: false, reason: "O pedido já foi enviado, entregue ou encerrado. Fale com o atendimento." };
    if (o.shipmentStatus && !NOT_SHIPPED.includes(o.shipmentStatus)) return { allowed: false, reason: "O pedido já foi postado. Fale com o atendimento." };
    return { allowed: true, reason: null };
  }
  // R-103 (lei: a desistência pode vir antes do recebimento, pelo site): a caminho → devolução "pedida antes da entrega"
  if (inTransit(o)) return { allowed: true, reason: null, beforeDelivery: true };
  if (o.status !== "delivered" && o.shipmentStatus !== "delivered") return { allowed: false, reason: "A devolução pode ser solicitada depois que o pedido é entregue." };
  const days = o.deliveredAt ? Math.floor((now.getTime() - o.deliveredAt.getTime()) / 86_400_000) : null;
  return { allowed: true, reason: null,
    note: days != null && days > afterSalesConfig.returnNoticeDays
      ? `A entrega foi há ${days} dias — acima dos ${afterSalesConfig.returnNoticeDays} dias do aviso de devolução. Você pode pedir mesmo assim: a solicitação será analisada.`
      : undefined };
}

/**
 * R-87, condição (d): solicitação dentro do direito de arrependimento (CDC art. 49 — 7 dias do recebimento; antes da entrega,
 * sempre). Conta em DIAS do calendário da loja (o 7º dia vale inteiro — revisão do PR #38). Sem data de entrega → dentro (lado
 * seguro). Troca não é arrependimento. Só DESTACA no painel para a equipe estornar (cancelamento: logo; devolução: quando o
 * produto voltar — decisão do dono de 11/10, R-103); não decide nada nem estorna sozinho.
 */
export function withdrawalWindow(type: string, createdAt: Date, deliveredAt: Date | null, reason?: string): boolean {
  if ((type !== "cancel" && type !== "return") || reason === "exchange") return false;
  if (!deliveredAt) return true;
  const day = (d: Date) => Date.parse(`${toCivilDate(d)}T00:00:00Z`);
  return day(createdAt) - day(deliveredAt) <= afterSalesConfig.withdrawalDays * 86_400_000;
}

/**
 * R-103 (revisão do PR #48, M-2): a data de entrega que vale para a marca é a PRIMEIRA conhecida — a do envio (rastreio) ou a do
 * pedido (confirmada pela equipe, às vezes dias depois). Mesma fonte da elegibilidade.
 */
export function firstDelivery(...dates: (Date | null | undefined)[]): Date | null {
  return dates.filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
}

/**
 * FONTE ÚNICA da "data da 1ª entrega conhecida" de um pedido (revisão independente do #135): a mais antiga entre a confirmação da
 * equipe e TODOS os envios (não só o mais recente). Usada no teto do estorno (R-107), no selo de arrependimento e na elegibilidade.
 */
export function knownDeliveryAt(orderDeliveredAt: Date | null | undefined, shipments: readonly { deliveredAt: Date | null }[] = []): Date | null {
  return firstDelivery(orderDeliveredAt, ...shipments.map((s) => s.deliveredAt));
}

/**
 * R-103: desistência pedida com o pedido a caminho = devolução com motivo de DESISTÊNCIA (nunca troca, danificado ou produto
 * diferente — o servidor nem aceita esses a caminho), criada antes da primeira entrega (ou ainda sem entrega). Derivado — sem coluna.
 */
export function requestedBeforeDelivery(r: { type: string; reason: string; createdAt: Date }, deliveredAt: Date | null): boolean {
  return r.type === "return" && (WITHDRAW_IN_TRANSIT.reasons as readonly string[]).includes(r.reason)
    && (!deliveredAt || r.createdAt.getTime() < deliveredAt.getTime());
}

export type AfterSalesChannels = { whatsappUrl: string | null; email: string | null; supportUrl: string };
/**
 * R-87, condição (c): confirmação = "recebida" + PRÓXIMO PASSO; na devolução, de onde mandar fotos (nunca obrigatórias). Só
 * canais configurados: sem WhatsApp, cita o e-mail da loja ou a página de Atendimento — nunca um link vazio. `withUrls`:
 * e-mail (endereços por extenso); a tela usa o texto sem endereço (o botão do WhatsApp e o rodapé já estão na página).
 */
export function afterSalesNextStep(type: string, ch: AfterSalesChannels, withUrls: boolean, beforeDelivery = false): { next: string; photos: string | null } {
  // R-103: desistência com o pedido a caminho — o texto definido pela coordenação; sem fotos (nada chegou ainda)
  if (type === "return" && beforeDelivery) return { next: WITHDRAW_IN_TRANSIT.next, photos: null };
  const next = type === "cancel"
    ? "Próximo passo: nossa equipe analisa a solicitação e responde por e-mail. Nada é cancelado ou estornado antes disso."
    : "Próximo passo: nossa equipe analisa a solicitação e manda as instruções por e-mail. Não envie o produto antes disso.";
  if (type !== "return") return { next, photos: null };
  const wa = ch.whatsappUrl ? (withUrls ? `pelo WhatsApp (${ch.whatsappUrl})` : "pelo WhatsApp") : null;
  const mail = ch.email ? `pelo e-mail ${ch.email}` : null;
  const support = withUrls ? `pela página de Atendimento (${ch.supportUrl})` : "pela página de Atendimento";
  const where = wa && mail ? `${wa} ou ${mail}` : wa ? `${wa} ou ${support}` : mail ?? support;
  return { next, photos: `Fotos do produto ajudam na análise, mas não são obrigatórias: se quiser, mande ${where}, informando o número do pedido.` };
}

/** Frase de "o que está acontecendo" para o cliente a partir da solicitação ativa mais recente. */
export function afterSalesBanner(r: { type: string; status: string } | null): { title: string; hint: string } | null {
  if (!r) return null;
  const s = STATUS_PUBLIC[r.status as AfterSalesStatus]; const t = TYPE_LABEL[r.type as AfterSalesType] ?? "Solicitação";
  return s ? { title: `${t}: ${s.label.toLowerCase()}`, hint: s.hint } : null;
}

/** Link externo de rastreio SÓ para transportadora conhecida e código válido (host fixo; nada vindo do usuário na URL além do código validado). */
export function trackingUrl(provider: string | null, code: string | null): string | null {
  if (!provider || !code) return null;
  const t = TRACKING_LINKS.find((x) => x.provider.test(provider) && x.code.test(code));
  return t ? t.url(encodeURIComponent(code)) : null;
}

/** Histórico visível ao cliente: só a natureza do fato e a data — nunca nota interna, autor ou motivo interno. */
export function publicHistory(audits: { action: string; createdAt: Date; after: unknown }[]): { at: Date; label: string }[] {
  return audits.flatMap((a) => {
    if (a.action === "after_sales.created") return [{ at: a.createdAt, label: "Solicitação recebida" }];
    const m = /^after_sales\.status\.(\w+)$/.exec(a.action);
    const s = m ? STATUS_PUBLIC[m[1] as AfterSalesStatus] : null;
    return s ? [{ at: a.createdAt, label: s.label }] : [];
  });
}
