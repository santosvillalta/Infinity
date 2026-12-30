"use server";
import { runAdminAction } from "@/lib/admin-action";
import { plural } from "@/lib/pt-format";
import { requireStepUp } from "@/modules/auth/step-up";
import { backWith } from "@/lib/admin-feedback";
import { fromDecimal, formatBRL } from "@/lib/money";
import { changeAfterSalesStatus } from "@/modules/after-sales/after-sales.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { authorizeReturn, cancelReturn, createReturnShipment, inspectReturnItem, receiveReturn, resolveQuarantine } from "@/modules/returns/returns.service";
import { cancelManualRefund, confirmManualRefund, recordUnknownRefundReview, requestRefund, setObservedRefundNote, verifyRefundWithGateway } from "@/modules/payments/refunds.service";
import { refreshTrackingAsAdmin } from "@/modules/shipping/tracking.service";
import { STATUS_PUBLIC } from "@config/after-sales";
import { ValidationError } from "@/lib/errors";
import { brand } from "@config/brand-text";

/*
 * Ações do pós-venda operacional. Cada uma: sessão + permissão no SERVIÇO, revalidação sob lock, chave de idempotência
 * gerada no servidor ao renderizar (campo `k`), auditoria. O navegador nunca manda status, tipo de movimento, provider
 * externo, id de outro pedido nem valor que não seja revalidado contra o teto calculado no servidor.
 */
const back = (fd: FormData) => `/admin/pos-venda/${String(fd.get("requestId") ?? "")}`;
const s = (fd: FormData, k: string) => { const v = fd.get(k); return v == null || v === "" ? undefined : String(v); };
const n = (fd: FormData, k: string) => { const v = s(fd, k); return v == null ? 0 : Number(v); };

// `to` vem VINCULADO no servidor (bind por botão), não de um campo do formulário
export async function changeAfterSalesAction(to: string, fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const r = await runAdminAction(async (u) => {
    await changeAfterSalesStatus(u, { id, to, version: fd.get("version"), note: fd.get("note") ? String(fd.get("note")) : undefined });
  });
  backWith(`/admin/pos-venda/${id}`, r, `Situação alterada para “${STATUS_PUBLIC[to as keyof typeof STATUS_PUBLIC]?.label ?? to}”. O cliente foi avisado por e-mail.`);
}

export async function executeCancellationAction(fd: FormData) {
  let msg = "Cancelamento executado."; let warning: string | undefined;
  const r = await runAdminAction(async (u) => {
    // revisão do #69 (B-7/B-8): o serviço decide o plano sob a trava e confere a permissão do EFEITO; só o cancelamento COM estorno
    // pede o código, logo antes de qualquer efeito (o não pago é operação, como em Pedidos)
    const out = await executeCancellation(u, { requestId: s(fd, "requestId"), idempotencyKey: s(fd, "k") },
      { beforeRefund: async () => { await requireStepUp(u, fd, "cancellation.refund"); } });
    msg = out.kind === "cancelled" ? "Pedido cancelado e reserva de estoque liberada."
      : out.kind === "already_done" ? "Este cancelamento já tinha sido executado — nada foi repetido."
      : out.refund.status === "succeeded" ? `Estorno de ${formatBRL(out.refund.amountCents)} concluído; pedido estornado.`
      : out.refund.status === "manual_pending" ? `Estorno de ${formatBRL(out.refund.amountCents)} registrado como PENDENTE (sem gateway ativo): devolva pelo meio de pagamento e confirme aqui.`
      : out.refund.status === "unknown" ? `O Mercado Pago não confirmou o resultado do estorno de ${formatBRL(out.refund.amountCents)}. NÃO faça outro estorno: o valor ficou reservado e ${brand.the} vai verificar se a devolução foi processada (use “Verificar situação no Mercado Pago”).`
      : out.refund.status === "processing" ? `Estorno de ${formatBRL(out.refund.amountCents)} aceito e em processamento no meio de pagamento. O valor fica reservado até a conclusão.`
      : "O meio de pagamento recusou o estorno. Nada foi devolvido — tente de novo ou use o estorno manual.";
    if (out.kind === "refund" && out.refund.status === "unknown") warning = msg;
  });
  backWith(back(fd), r, msg, warning);
}

export async function authorizeReturnAction(fd: FormData) {
  const items = [...fd.keys()].filter((k) => k.startsWith("q:")).map((k) => ({ orderItemId: k.slice(2), quantity: n(fd, k) })).filter((x) => x.quantity > 0);
  const r = await runAdminAction(async (u) => { await authorizeReturn(u, { requestId: s(fd, "requestId"), items }); });
  backWith(back(fd), r, "Devolução autorizada. O cliente foi avisado por e-mail.");
}

export async function reverseShipmentAction(fd: FormData) {
  const mode = s(fd, "mode");
  const r = await runAdminAction(async (u) => {
    await createReturnShipment(u, mode === "provider"
      ? { mode, returnCaseId: s(fd, "returnCaseId"), providerId: s(fd, "providerId"), idempotencyKey: s(fd, "k") }
      : { mode, returnCaseId: s(fd, "returnCaseId"), carrier: s(fd, "carrier"), serviceName: s(fd, "serviceName"), trackingCode: s(fd, "trackingCode"), trackingProvider: s(fd, "trackingProvider"), idempotencyKey: s(fd, "k") });
  });
  backWith(back(fd), r, mode === "provider" ? "Etiqueta de devolução gerada." : "Envio de devolução registrado.");
}

export async function cancelReturnAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await cancelReturn(u, { returnCaseId: s(fd, "returnCaseId"), version: s(fd, "version") }); });
  backWith(back(fd), r, "Devolução cancelada.");
}

export async function receiveReturnAction(fd: FormData) {
  const items = [...fd.keys()].filter((k) => k.startsWith("r:")).map((k) => ({ returnItemId: k.slice(2), quantityReceived: n(fd, k) }));
  const r = await runAdminAction(async (u) => { await receiveReturn(u, { returnCaseId: s(fd, "returnCaseId"), version: s(fd, "version"), items }); });
  backWith(back(fd), r, "Recebimento registrado. Estoque e reembolso NÃO foram alterados — siga para a inspeção.");
}

export async function inspectAction(fd: FormData) {
  const decisions = (["restock", "quarantine", "damaged"] as const).map((kind) => ({ kind, quantity: n(fd, kind) })).filter((d) => d.quantity > 0);
  const r = await runAdminAction(async (u) => {
    await inspectReturnItem(u, { returnItemId: s(fd, "returnItemId"), condition: s(fd, "condition"), note: s(fd, "note"), decisions, idempotencyKey: s(fd, "k") });
  });
  backWith(back(fd), r, decisions.some((d) => d.kind === "restock") ? "Inspeção registrada e estoque vendável atualizado." : "Inspeção registrada.");
}

export async function quarantineAction(fd: FormData) {
  const r = await runAdminAction(async (u) => {
    await resolveQuarantine(u, { returnItemId: s(fd, "returnItemId"), kind: s(fd, "kind"), quantity: s(fd, "quantity"), idempotencyKey: s(fd, "k") });
  });
  backWith(back(fd), r, s(fd, "kind") === "quarantine_release" ? "Liberado da quarentena para venda." : "Descartado da quarentena (não vendável).");
}

export async function refundAction(fd: FormData) {
  let msg = ""; let warning: string | undefined;
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "refund.return");                                      // B1: estorno = ação crítica
    const amount = s(fd, "amount");
    const out = await requestRefund(u, { orderId: s(fd, "orderId"), reason: s(fd, "reason"), returnCaseId: s(fd, "returnCaseId"), afterSalesRequestId: s(fd, "afterSalesRequestId"),
      ...(amount ? { amountCents: fromDecimal(amount) } : {}), idempotencyKey: s(fd, "k") });
    msg = out.status === "succeeded" ? `Estorno de ${formatBRL(out.amountCents)} concluído.` : out.status === "manual_pending"
      ? `Estorno de ${formatBRL(out.amountCents)} PENDENTE (sem gateway ativo): devolva pelo meio de pagamento e confirme aqui.`
      : out.status === "failed" ? "O meio de pagamento recusou o estorno. Nada foi devolvido."
      : out.status === "unknown" ? `O Mercado Pago não confirmou o resultado do estorno de ${formatBRL(out.amountCents)}. NÃO faça outro estorno: o valor ficou reservado e ${brand.the} vai verificar se a devolução foi processada (use “Verificar situação no Mercado Pago”).`
      : "Estorno aceito e em processamento no meio de pagamento. O valor fica reservado até a conclusão.";
    // resultado desconhecido vai em DESTAQUE como atenção — nem sucesso, nem "falhou"
    if (out.status === "failed") return { error: msg };
    if (out.status === "unknown") warning = msg;
  });
  backWith(back(fd), r, msg, warning);
}

export async function confirmManualRefundAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "refund.confirm_manual"); await confirmManualRefund(u, String(fd.get("refundId") ?? "")); });
  backWith(back(fd), r, "Estorno manual confirmado como realizado.");
}
export async function cancelManualRefundAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await cancelManualRefund(u, String(fd.get("refundId") ?? "")); });
  backWith(back(fd), r, "Estorno manual cancelado — o valor voltou a ficar disponível.");
}

/**
 * 26C.3 — "Verificar situação no Mercado Pago" de um estorno sem resultado final. Só CONSULTA o gateway (nunca cria estorno);
 * permissão `refunds.execute` no serviço. Serve às duas telas (pós-venda e pedido) pelo campo `back` restrito ao painel.
 */
export async function verifyRefundAction(fd: FormData) {
  let msg = ""; let warning: string | undefined;
  const r = await runAdminAction(async (u) => {
    const out = await verifyRefundWithGateway(u, String(fd.get("refundId") ?? ""));
    msg = out.status === "succeeded" ? "Confirmado no Mercado Pago: o estorno foi concluído."
      : out.status === "failed" ? "Verificado: o Mercado Pago NÃO executou este estorno. Nada foi devolvido e o valor voltou a ficar disponível."
      : out.status === "processing" ? "O Mercado Pago aceitou o estorno e ainda está processando. O valor continua reservado."
      : out.status === "skipped" ? (out.code === "cooldown" ? "Verificado há poucos segundos — aguarde um instante antes de consultar de novo." : "Este estorno já tem resultado final.")
      : out.code === "identity_unproven" ? "O Mercado Pago tem estorno neste pagamento, mas nada prova que é este (a resposta do pedido de estorno se perdeu). O valor continua reservado — confira no painel do Mercado Pago e não faça outro estorno."
      : "Ainda sem confirmação do Mercado Pago. O valor continua reservado — não faça outro estorno; a verificação automática continua.";
    if (out.status === "unknown" || out.status === "processing") warning = msg;
  });
  const to = s(fd, "back");
  backWith(to && /^\/admin\/[\w/-]+$/.test(to) ? to : "/admin/pos-venda", r, msg, warning);
}

/** A-5: registra a análise humana de um estorno `unknown` — só auditoria; o valor continua reservado (serviço). */
export async function recordUnknownRefundReviewAction(fd: FormData) {
  let msg = "";
  const r = await runAdminAction(async (u) => {
    const out = await recordUnknownRefundReview(u, String(fd.get("refundId") ?? ""), { justification: s(fd, "justification") ?? "", externalEvidence: s(fd, "externalEvidence") ?? "" });
    msg = `Análise registrada na auditoria. O estorno continua com resultado desconhecido e o valor continua reservado — não faça outro estorno deste valor.${out.consulted ? "" : " O Mercado Pago não respondeu agora; a verificação automática continua."}`;
  });
  const to = s(fd, "back");
  backWith(to && /^\/admin\/[\w/-]+$/.test(to) ? to : "/admin/pos-venda", r, msg);
}

/** A-10: motivo (opcional) de um estorno feito no painel do Mercado Pago — só auditoria, sem efeito em valores. */
export async function observedRefundNoteAction(fd: FormData) {
  let msg = "";
  const r = await runAdminAction(async (u) => {
    const out = await setObservedRefundNote(u, String(fd.get("observationId") ?? ""), { note: String(fd.get("note") ?? "") });
    msg = out.changed ? "Motivo do estorno registrado." : "Nada mudou no motivo.";
  });
  const to = s(fd, "back");
  backWith(to && /^\/admin\/[\w/-]+$/.test(to) ? to : "/admin/pos-venda", r, msg);
}

export async function refreshTrackingAction(fd: FormData) {
  let msg = "";
  const r = await runAdminAction(async (u) => {
    const out = await refreshTrackingAsAdmin(u, { kind: s(fd, "kind") === "return" ? "return" : "shipment", id: String(fd.get("id") ?? "") });
    msg = out.status === "synced" ? (out.added ? `Rastreio atualizado: ${plural(out.added, "evento novo", "eventos novos")}.` : "Rastreio atualizado: nenhum evento novo.")
      : out.status === "cooldown" ? "Rastreio atualizado há pouco — aguarde alguns minutos." : out.status === "failed" ? "Não foi possível atualizar o rastreio agora (ver resumo abaixo)." : "Sem rastreio automático para este envio.";
  });
  const to = s(fd, "back"); // retorno só para rota do PRÓPRIO painel (sem redirecionamento aberto)
  backWith(to && /^\/admin\/[\w/-]+$/.test(to) ? to : back(fd), r, msg);
}
