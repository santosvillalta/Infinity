import Link from "next/link";
import { SuccessToast } from "@/components/admin/toast";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { StaffConversationPanel } from "@/components/admin/staff-conversation";
import { getOrder, orderMoneyAttention, ADMIN_MOVABLE, STOCK_EXCEPTION_BLOCK } from "@/modules/orders/orders.service";
import { orderProductThumbs } from "@/modules/orders/order-thumbs";
import { ProductThumb } from "@/components/admin/product-thumb";
import { PAYMENT_EXCEPTION_LABEL, type PaymentExceptionKind } from "@config/payments";
import { NotFoundError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { canTransition } from "@config/order-status";
import { PartnerOrderBadge } from "@/components/admin/partner-order-badge";
import { Section, Alert, PageHeader, btn, btnGhost, input, StatusBadge, Card } from "@/components/admin/ui";
import { cn } from "@/components/admin/ui/cn";
import { orderNextStep } from "@/modules/orders/next-step";
import { NextStepAction } from "@/components/admin/next-step-action";
import { activeRequestsForOrder } from "@/modules/after-sales/after-sales.service";
import { STATUS_PUBLIC, TYPE_LABEL } from "@config/after-sales";
import { pickupPanelForOrder } from "@/modules/pickup-express";
import { PickupHandoffPanel } from "@/components/admin/pickup-handoff-panel";
import { labelPriceAction, collectPickupAction, resetPickupCodeAction, markPickupReadyAction, changeStatusAction, shipmentAction, cancelAction, refundAction, noteAction, verifyPaymentCreationAction, allocateExceptionStockAction, acknowledgeExceptionAction, verifyExceptionAction, verifyCheckoutSessionAction } from "../actions";
import { getCheckoutProAdminView } from "@/modules/payments/checkout-charges.service";
import { CHECKOUT_SESSION_STATE_LABEL, CHECKOUT_CHARGE_DISPUTE_ACTION, CHECKOUT_CHARGE_VERDICT_LABEL, HELD_CHARGE_CANCEL, VERIFY_SESSION_BUTTON, checkoutSessionAction, sessionNeedsChargeAction } from "@config/checkout-pro";
import { refundCodeLabel } from "@config/returns";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { ShipmentLabelPanel } from "@/components/admin/shipment-label-panel";
import { buildLabelData, isStorePickupOrder } from "@/modules/orders/shipment-label-data";
import { orderLabelVolumes } from "@/modules/orders/shipment-label.service";
import { canPrepareShipment } from "@/modules/orders/shipment-prep";
import { suggestBox } from "@/modules/shipping/label-price";
import { LabelPricePanel } from "@/components/admin/label-price-panel";
import { ImpactPanel } from "@/components/admin/impact-panel";
import type { AdminActionKey } from "@config/admin-actions";
import { orderStatusLabels, paymentStatusLabels, paymentMethodLabels, shipmentStatusLabels, labelFor, orderHistoryLabel } from "@config/labels";
import { randomUUID } from "node:crypto";
import { listObservedProviderRefunds, listRefunds, refundSummary } from "@/modules/payments/refunds.service";
import { trackingEventsFor } from "@/modules/shipping/tracking.service";
import { selectableTrackingProviders } from "@/modules/shipping/logistics.registry";
import { recordUnknownRefundReviewAction, observedRefundNoteAction, refreshTrackingAction, verifyRefundAction } from "../../pos-venda/actions";
import { CheckoutProRefundNotice, ObservedRefunds } from "@/components/admin/observed-refunds";
import { RefundEntry } from "@/components/admin/refund-entry";
import { SHIPPING_HOLD_MESSAGE, TRACKING_ERROR_LABEL, TRACKING_EVENT_LABEL, type TrackingErrorCode, type TrackingEventStatus } from "@config/logistics";
import { brand } from "@config/brand-text";

/** "Entregue" aqui é CONFIRMAÇÃO MANUAL (envio sem rastreamento integrado) — registrada e auditada em nome de quem confirma. */
const LABEL: Record<string, string> = { preparing: "Marcar em preparação", shipped: "Marcar como enviado", delivered: "Confirmar entrega (manual)" };
/** Painel de impacto de cada mudança de situação (config/admin-actions.ts — o que `changeOrderStatus` faz em cada uma). */
const STEP_IMPACT = { preparing: "order.prepare", shipped: "order.ship", delivered: "order.deliver" } as const satisfies Record<string, AdminActionKey>;

export default async function OrderDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; ok?: string; msg?: string; aviso?: string }> }) {
  const user = await requireCurrentUser();
  const su = stepUpView(user);                                       // B1: estornar pede o código do aplicativo de novo
  const { id } = await params; const { erro, ok, msg, aviso } = await searchParams;
  let o; try { o = await getOrder(user, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  const thumbs = await orderProductThumbs(user, [o.id]);   // foto atual do produto (só leitura; o pedido não muda)
  const c = o.customerSnapshot as { name?: string; email?: string; phone?: string; document?: string | null };
  const addr = o.shippingAddress as Record<string, string>;
  const ship = o.shippingSelected as { displayName?: string; priceStatus?: string; couponNotApplied?: { code: string; reason: string }; couponOutweighed?: { code: string; savingsCents: number }; storeSubsidyCents?: number; fullPriceCents?: number } | null;
  const shipment = o.shipments[0] ?? null;
  const payment = o.payments[0] ?? null;
  const unconfirmed = !!payment && (payment.creationStatus === "unknown" || payment.creationStatus === "requesting");
  // R-37: exceções financeiro-operacionais — a regra (bloqueio de expedição) é do serviço/banco; a tela explica e oferece a resolução
  const openExceptions = o.paymentExceptions.filter((e) => e.status === "open");
  const stockBlocked = openExceptions.some((e) => e.kind === "paid_without_stock");
  const canWrite = user.permissions.includes("orders.status");
  const H = () => <input type="hidden" name="orderId" value={o.id} />;
  const pv = await activeRequestsForOrder(o.id);   // 24B.3: solicitação do cliente em andamento (aviso antes de expedir/cancelar)
  // Etapa 25: HOLD de expedição (cancelamento em andamento) — a regra é do serviço; a tela só explica e desabilita
  const hold = pv.some((r) => r.type === "cancel") && !["shipped", "delivered"].includes(o.status);
  const canRefund = user.permissions.includes("refunds.execute");
  const anchor = "scroll-mt-20 focus:outline-none";   // alvo das âncoras da próxima ação (focável com tabIndex={-1})
  // situações em que `registerShipment` aceita salvar a expedição (revisão do #59, B6 — a mesma lista do serviço)
  const canSaveShipment = ["paid", "preparing", "shipped"].includes(o.status);
  const [summary, refunds, observed, events, cpSessions] = await Promise.all([refundSummary(o.id), listRefunds(o.id), listObservedProviderRefunds(o.id), shipment ? trackingEventsFor({ kind: "shipment", id: shipment.id }, 20) : [], getCheckoutProAdminView(user, o.id)]);
  // revisão do PR #53: cobrança retida ou em disputa no bloco do Checkout Pro — a tela não diz "não exige ação"/"Nenhuma ação"
  const cpChargeAction = cpSessions.some((cs) => sessionNeedsChargeAction(cs.chargeObservations));
  const trackers = selectableTrackingProviders();
  const fmtD = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
  // topo: a PRÓXIMA AÇÃO (mesma regra da Operação de hoje; lado seguro primeiro), DEPOIS das leituras: pendências de dinheiro
  // (disputa, cobrança retida, estorno sem resultado confirmado, barreira de estorno) lidas com os MESMOS predicados do serviço
  // (revisão do PR #54, MÉDIA-1). A situação do pedido fica só no cartão "Pedido"
  const money = await orderMoneyAttention(user, o.id);
  const pickup = await pickupPanelForOrder(user, o.id);   // retirada expressa: a entrega é só pelo código (a expedição e os botões de envio não valem)
  // R-237 P1 (COPIAR_DADOS_ENVIO.md): quadro "Dados para a etiqueta do Melhor Envio" — as mesmas travas do formulário de expedição; só leitura (a cópia é no navegador, nada vai ao servidor)
  // R-237: os dois quadros (preço e dados da etiqueta) aparecem na mesma condição; a consulta de preço confere de novo no servidor
  const volumes = canWrite && canPrepareShipment({ status: o.status, pickup: !!pickup || isStorePickupOrder(o.shippingSelected), cancelRequested: hold, stockBlocked })
    ? await orderLabelVolumes(user, o.id) : null;
  const labelData = volumes ? buildLabelData({
    customer: c, address: addr, service: ship?.displayName ?? null, shippingCents: o.shippingCents,
    items: o.items.map((i) => ({ productId: i.productId, name: i.nameSnapshot, offerLabel: i.offerLabelSnapshot, quantity: i.quantity, totalCents: i.totalCents, volume: volumes[i.id] ?? null })),
  }) : null;
  const generalStep = orderNextStep({ status: o.status, hasShipment: !!shipment, tracking: shipment?.trackingCode ?? null, paymentUnconfirmed: unconfirmed,
    openExceptions: openExceptions.length, cancelHold: hold, ...money });
  const step = pickup && generalStep && (generalStep.target === "situacao" || generalStep.target === "expedicao") ? { label: "Conferir o código do motorista", target: "retirada" as const } : generalStep;
  const customerDigits = (c.phone ?? "").replace(/\D/g, "");
  const customerWhatsapp = pickup && customerDigits.length >= 10 && user.permissions.includes("customers.read")
    ? `https://wa.me/${customerDigits.length <= 11 ? `55${customerDigits}` : customerDigits}?text=${encodeURIComponent(`Olá! Aqui é ${brand.of}, sobre a retirada do pedido nº ${o.number}.`)}` : null;

  return (<div>
    <PageHeader title={`Pedido #${o.number}`} breadcrumbs={[{ label: "Pedidos", href: "/admin/pedidos" }, { label: `#${o.number}` }]}
      description={`Feito em ${o.placedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`}
      meta={o.partnerName ? <PartnerOrderBadge name={o.partnerName} discount={o.partnerDiscount} /> : undefined}
      actions={<NextStepAction step={step} canWrite={canWrite} />} />
    {pv.length > 0 && <div id="solicitacao" tabIndex={-1} role="region" aria-label="Solicitação do cliente" className={anchor}><Alert kind="warn">Este pedido tem {pv.length === 1 ? "uma solicitação" : `${pv.length} solicitações`} do cliente em andamento: {pv.map((r) => `${TYPE_LABEL[r.type as "cancel" | "return"]} (${STATUS_PUBLIC[r.status as "open"].label.toLowerCase()})`).join(", ")}. {pv.map((r) => <Link key={r.id} className="underline" href={`/admin/pos-venda/${r.id}`}>Abrir</Link>)}</Alert></div>}
    {/* pedido, pagamento e envio são dimensões distintas — cada uma com sua própria situação */}
    <div className="mb-4 grid gap-2 sm:grid-cols-3" aria-label="Situação do pedido, do pagamento e do envio">
      <Card className="p-3"><p className="text-xs text-slate-500">Pedido</p><StatusBadge value={o.status} dict={orderStatusLabels} /></Card>
      <Card className="p-3"><p className="text-xs text-slate-500">Pagamento</p>{payment ? (unconfirmed ? <span className="text-sm font-medium text-ad-warning">Resultado não confirmado</span> : <StatusBadge value={payment.status} dict={paymentStatusLabels} />) : <span className="text-sm text-slate-500">sem pagamento</span>}
        {openExceptions.length > 0 && <span className="mt-1 block text-xs font-semibold text-ad-danger">Exige ação — ver abaixo</span>}</Card>
      <Card className="p-3"><p className="text-xs text-slate-500">Envio</p>{shipment ? <StatusBadge value={shipment.status} dict={shipmentStatusLabels} /> : <span className="text-sm text-slate-500">{ship?.displayName ?? "não iniciado"}</span>}</Card>
    </div>
    {erro && <Alert kind="error">{erro}</Alert>}{ok && !erro && <SuccessToast text="Atualizado." />}{aviso && !erro && <Alert kind="warn">{aviso}</Alert>}{msg && !erro && !aviso && <SuccessToast text={msg} />}
    {pickup && <div id="retirada" tabIndex={-1} className={anchor}><PickupHandoffPanel orderId={o.id} panel={pickup} canWrite={canWrite} stepUp={su} customerWhatsapp={customerWhatsapp} actions={{ collect: collectPickupAction, reset: resetPickupCodeAction, ready: markPickupReadyAction }} /></div>}

    {/* Checkout Pro: sessões (preferências) e cobranças observadas. Retida = dinheiro possivelmente recebido SEM efeito automático */}
    {cpSessions.length > 0 && <section id="mercadopago" tabIndex={-1} aria-label="Pagamento pelo Mercado Pago (Checkout Pro)" data-checkout-pro-admin className={`mb-4 rounded-lg border border-slate-200 p-4 text-sm dark:border-slate-700 ${anchor}`}>
      <p className="font-semibold">Pagamento pelo Mercado Pago (Checkout Pro)</p>
      {cpSessions.map((cs) => { const L = CHECKOUT_SESSION_STATE_LABEL[cs.state as keyof typeof CHECKOUT_SESSION_STATE_LABEL]; const action = checkoutSessionAction(cs.state, o.status, sessionNeedsChargeAction(cs.chargeObservations, openExceptions.length));
        return (<div key={cs.id} className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700" data-checkout-session-state={cs.state}>
          <p><span className="font-medium">{L?.title ?? cs.state}</span> · {formatBRL(cs.amountCents)} · ambiente esperado: {cs.expectedEnvironment} · prazo {fmtD(cs.termEndsAt)}</p>
          {action && <p className="mt-1 text-slate-600 dark:text-slate-300">{action}</p>}
          <p className="mt-1 font-mono text-xs text-slate-500">ref {cs.externalReference}{cs.preferenceId ? ` · preferência ${cs.preferenceId}` : ""}{cs.envCheckDetail ? ` · conferência: ${cs.envCheckDetail}` : ""}{cs.failureCode ? ` · falha: ${cs.failureCode}` : ""}</p>
          <p className="mt-1 text-xs text-slate-500">Última verificação: {fmtD(cs.lastDiscoveredAt)}{cs.lastDiscoveryCode ? ` (${cs.lastDiscoveryCode})` : ""} · próxima: {cs.nextDiscoveryAt ? fmtD(cs.nextDiscoveryAt) : "sem verificação automática (fora da janela de busca)"}{cs.expireRequestedAt ? ` · fim da vigência pedido em ${fmtD(cs.expireRequestedAt)} (${cs.expireRequestCode}) — não prova encerramento` : ""}</p>
          {cs.chargeObservations.length > 0 && <ul className="mt-2 grid gap-1" aria-label="Cobranças observadas no Mercado Pago">{cs.chargeObservations.map((ob) => { const V = CHECKOUT_CHARGE_VERDICT_LABEL[ob.verdict as keyof typeof CHECKOUT_CHARGE_VERDICT_LABEL];
            return <li key={ob.externalId} data-charge-verdict={ob.verdict} className={ob.verdict !== "linked" || ob.disputeOpen ? "font-medium text-ad-danger" : ""}>
              Cobrança {ob.externalId}: {ob.providerStatus ?? "?"}{ob.statusDetail ? ` (${ob.statusDetail})` : ""} · {ob.amountCents != null ? formatBRL(ob.amountCents) : "valor ?"} · {ob.paymentTypeId ?? "?"}{ob.installments && ob.installments > 1 ? ` ${ob.installments}x` : ""} — {V?.title ?? ob.verdict}{ob.verdictDetail && ob.verdict !== "linked" ? ` (${ob.verdictDetail})` : ""}{ob.disputeOpen ? " · DISPUTA ABERTA: expedição bloqueada" : ""}
              {V?.action && ob.verdict !== "linked" && <span className="block text-xs font-normal text-slate-600 dark:text-slate-300">{V.action}</span>}
              {ob.disputeOpen && <span className="block text-xs font-normal text-slate-600 dark:text-slate-300">{CHECKOUT_CHARGE_DISPUTE_ACTION}</span>}</li>; })}</ul>}
          {cs.state !== "failed" && <form action={verifyCheckoutSessionAction} className="mt-2 grid gap-2"><H /><input type="hidden" name="sessionId" value={cs.id} /><ImpactPanel action="payment.verify" compact /><button className={`${btnGhost} justify-self-start`}>{VERIFY_SESSION_BUTTON}</button></form>}
        </div>); })}
    </section>}

    {/* R-37: dinheiro recebido que NÃO pode seguir o fluxo normal — nunca resolvido por estorno/cancelamento automático */}
    {openExceptions.map((e, i) => { const L = PAYMENT_EXCEPTION_LABEL[e.kind as PaymentExceptionKind];
      const d = e.detail as { items?: { sku: string; name: string; quantity: number; available: number }[]; externalId?: string; amountCents?: number | null };
      return (<section key={e.id} id={i === 0 ? "excecoes" : undefined} tabIndex={i === 0 ? -1 : undefined} role="alert" aria-label={L.title} data-payment-exception={e.kind} className={`mb-4 rounded-lg border-2 border-ad-danger bg-ad-danger-bg p-4 text-sm ${anchor}`}>
        <p className="font-semibold text-ad-danger">{L.title}</p>
        <p className="mt-1">{L.action}</p>
        {d.items && d.items.length > 0 && <ul className="mt-2 list-disc pl-5" aria-label="Itens sem estoque">{d.items.map((i) => <li key={i.sku}><span className="font-mono">{i.sku}</span> {i.name}: faltam {i.quantity - i.available} de {i.quantity} (disponível {i.available} na aprovação)</li>)}</ul>}
        {d.externalId && <p className="mt-2 text-xs">Cobrança no Mercado Pago: <span className="font-mono">{d.externalId}</span>{d.amountCents != null ? ` · ${formatBRL(d.amountCents)}` : ""}</p>}
        <p className="mt-1 text-xs opacity-70">Aberta em {fmtD(e.openedAt)}</p>
        {/* painel de impacto de cada ação desta pendência (config/admin-actions.ts) */}
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {e.kind === "paid_without_stock" && canWrite && <ImpactPanel action="exception.allocate_stock" />}
          {canRefund && <div className="grid content-start gap-2"><ImpactPanel action="exception.verify" compact /><ImpactPanel action="exception.acknowledge" compact /></div>}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {e.kind === "paid_without_stock" && canWrite && <form action={allocateExceptionStockAction}><H /><input type="hidden" name="exceptionId" value={e.id} /><button className={btn}>Alocar estoque agora</button></form>}
          {canRefund && <form action={verifyExceptionAction}><H /><input type="hidden" name="exceptionId" value={e.id} /><button className={btnGhost}>Verificar devolução no Mercado Pago</button></form>}
          {canRefund && <form action={acknowledgeExceptionAction} className="flex flex-wrap items-end gap-1"><H /><input type="hidden" name="exceptionId" value={e.id} />
            <label className="text-xs">Ciência (o que foi verificado/combinado)<input name="note" required minLength={10} maxLength={500} placeholder="Ex.: cliente avisado; estorno combinado" className={input} /></label>
            <ConfirmButton variant="secondary" message="Registrar ciência em seu nome? A pendência CONTINUA aberta até o estoque ser alocado ou o valor ser devolvido.">Registrar ciência</ConfirmButton></form>}
        </div>
      </section>); })}
    {o.latePaymentReacquiredStock && <Alert kind="warn">Pagamento confirmado DEPOIS de a reserva expirar — o estoque ainda estava disponível e foi realocado automaticamente para este pedido.</Alert>}

    <div className="grid gap-4 md:grid-cols-2">
      <Section title="Cliente">
        <p className="text-sm">{c.name}<br />{c.email}<br />{c.phone}{c.document ? <><br />Documento: {c.document}</> : null}</p>
      </Section>
      <Section title="Entrega">
        <p className="text-sm">{addr.recipient} · {addr.street}, {addr.number}{addr.complement ? ` - ${addr.complement}` : ""}<br />{addr.district} · {addr.city}/{addr.state} · CEP {addr.zip}</p>
        <p className="mt-2 text-xs opacity-70">Método: {ship?.displayName ?? "—"}{ship?.priceStatus === "not_quoted" && " (a combinar)"}</p>
        {/* R-190: frete grátis com teto — quanto a loja pagou do frete cotado (o cliente pagou o "Frete" do resumo) */}
        {ship?.storeSubsidyCents ? <p className="mt-1 text-xs">Frete grátis: a loja pagou {formatBRL(ship.storeSubsidyCents)} do frete cotado{ship.fullPriceCents ? ` de ${formatBRL(ship.fullPriceCents)}` : ""}.</p> : null}
        {/* 2ª passada da revisão final (B-1): o cliente aplicou cupom de frete grátis que não valeu nesta entrega */}
        {ship?.couponNotApplied && <p className="mt-1 text-xs">Cupom de frete grátis {ship.couponNotApplied.code} não aplicado: {ship.couponNotApplied.reason === "not_quoted"
          ? o.partnerDiscount ? "a entrega é a combinar." : "a entrega é a combinar — o cliente foi avisado de que o frete é combinado depois; decida se honra o frete grátis."
          : pickup ? "a retirada expressa não tem frete da loja para zerar." : "o frete já era grátis nesta entrega."}{o.partnerDiscount && " No lugar dele, valeu o desconto do parceiro."}</p>}
        {/* dono, 20/12 (Arq 51): o cupom digitado valia, mas o desconto do parceiro era maior ou igual */}
        {ship?.couponOutweighed && <p className="mt-1 text-xs">Cupom {ship.couponOutweighed.code} não usado: ele daria {formatBRL(ship.couponOutweighed.savingsCents)}, e o desconto do parceiro deu {formatBRL(o.discountCents)}. Vale o maior (no empate, o do parceiro), e o uso do cupom não foi gasto.</p>}
      </Section>
    </div>

    <Section title="Itens">
      <table className="w-full text-sm"><tbody>
        {o.items.map((i) => (<tr key={i.id} className="border-b border-black/5">
          <td className="py-1.5"><span className="flex items-center gap-3"><ProductThumb thumb={thumbs[i.productId]} /><span className="min-w-0">{i.quantity}× {i.nameSnapshot} <span className="opacity-60">({i.offerLabelSnapshot})</span><span className="block font-mono text-xs opacity-60">{i.skuSnapshot}</span></span></span></td>
          <td className="text-right">{formatBRL(i.totalCents)}{o.canSeeCost && i.unitCostSnapshotCents != null && <span className="block text-xs opacity-60">custo {formatBRL(i.unitCostSnapshotCents * i.baseUnits)}</span>}</td></tr>))}
      </tbody></table>
      <div className="mt-3 text-sm">
        <div className="flex justify-between"><span>Subtotal</span><span>{formatBRL(o.subtotalCents)}</span></div>
        {o.discountCents > 0 && <div className="flex justify-between"><span>{o.partnerDiscount && o.partnerName ? `Desconto parceiro ${o.partnerName}` : `Desconto ${o.couponCode ?? ""}`}</span><span>− {formatBRL(o.discountCents)}</span></div>}
        <div className="flex justify-between"><span>Frete cobrado</span><span>{formatBRL(o.shippingCents)}</span></div>
        <div className="flex justify-between font-semibold"><span>Total</span><span>{formatBRL(o.totalCents)}</span></div>
      </div>
    </Section>

    <Section title="Pagamento" anchorId="pagamento">
      {payment ? (<p className="text-sm" data-payment-creation={payment.creationStatus}>{labelFor(paymentMethodLabels, payment.method).label} · {unconfirmed ? <b>Resultado ainda não confirmado</b> : payment.creationStatus === "failed" ? "Cobrança não criada — nada foi cobrado" : labelFor(paymentStatusLabels, payment.status).label}{payment.installments > 1 ? ` · ${payment.installments}×` : ""}{payment.cardLast4 ? ` · final ${payment.cardLast4}` : ""}
        {o.canSeeCost && payment.gatewayFeeCents != null && <span className="block text-xs opacity-60">taxa do gateway {formatBRL(payment.gatewayFeeCents)}</span>}</p>) : <p className="text-sm opacity-60">Sem pagamento registrado.</p>}
      {/* R-37: a cobrança pode existir no Mercado Pago sem a resposta ter chegado — só a CONSULTA resolve; nada de cobrar de novo */}
      {payment && unconfirmed && <Alert kind="warn">
        <b>Não gere outra cobrança nem cancele o pedido.</b> {brand.The} está verificando se o Mercado Pago criou esta cobrança ({formatBRL(payment.amountCents)}).
        <span className="mt-1 block text-xs">{refundCodeLabel(payment.lastReconcileCode ?? payment.failureCode) ? <>Situação: {refundCodeLabel(payment.lastReconcileCode ?? payment.failureCode)}. </> : null}Referência: <span className="font-mono">{payment.externalReference ?? "—"}</span> · última verificação: {fmtD(payment.lastReconciledAt)} · próxima automática: {payment.nextReconcileAt ? fmtD(payment.nextReconcileAt) : "manual"}</span>
        <form action={verifyPaymentCreationAction} className="mt-2 grid gap-2"><input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="paymentId" value={payment.id} />
          <ImpactPanel action="payment.verify" compact />
          <button type="submit" className={`${btnGhost} justify-self-start`}>Verificar situação no Mercado Pago</button></form>
      </Alert>}
      {canWrite && <div className="mt-3 grid gap-3 md:grid-cols-2">
        {o.status === "awaiting_payment" && !unconfirmed && <form action={cancelAction} className="space-y-1"><H />
          {/* baixos parte 3 (R-114): com cobrança RETIDA (a mesma leitura do topo), cancelar não devolve esse dinheiro */}
          {money.heldCharge ? <p className="text-xs font-medium text-ad-warning"><b>Cancelar</b> = desistir do pedido e liberar a reserva de estoque. {HELD_CHARGE_CANCEL.notice}</p>
            : <p className="text-xs text-slate-500"><b>Cancelar</b> = desistir de um pedido ainda não pago. Libera a reserva de estoque; não envolve devolver dinheiro.</p>}
          <ImpactPanel action="cancellation.execute" />
          <div className="flex items-end gap-1"><label className="sr-only" htmlFor="motivo-cancel">Motivo do cancelamento</label><input id="motivo-cancel" name="reason" required placeholder="Motivo do cancelamento" className={input} /><ConfirmButton message={money.heldCharge ? `Cancelar este pedido? A reserva de estoque será liberada. ${HELD_CHARGE_CANCEL.confirm}` : "Cancelar este pedido? A reserva de estoque será liberada."}>Cancelar pedido</ConfirmButton></div></form>}
        {/* A-10: pagamento do Checkout Pro não tem estorno pela Infinity — só a orientação (o servidor também recusa) */}
        {summary?.refundChannel === "provider_panel" && (payment?.status === "approved" || payment?.status === "partially_refunded") && <CheckoutProRefundNotice />}
        {canRefund && summary && summary.refundChannel === "infinity" && summary.availableCents > 0 && (payment?.status === "approved" || payment?.status === "partially_refunded") && <form action={refundAction} className="space-y-1"><H /><input type="hidden" name="k" value={randomUUID()} />
          {summary.unknown + summary.processing > 0 && <p className="text-xs font-medium text-ad-warning">Há {formatBRL(summary.unknown + summary.processing)} em estorno sem resultado confirmado — esse valor está reservado e NÃO entra no disponível. Não repita aquele estorno: use “Verificar situação no Mercado Pago” abaixo.</p>}
          <p className="text-xs text-slate-500"><b>Estornar</b> = devolver dinheiro pelo meio de pagamento (disponível: {formatBRL(summary.availableCents)}). Não é devolução de mercadoria: se o pedido já saiu, NADA volta ao estoque — o retorno físico segue o pós-venda (recebimento e inspeção).</p>
          <ImpactPanel action="refund.execute" />
          <StepUpField stepUp={su} id="su-estorno" />
          <div className="flex items-end gap-1"><label className="sr-only" htmlFor="valor-estorno">Valor parcial</label><input id="valor-estorno" name="amount" placeholder={`Valor (vazio = ${formatBRL(summary.availableCents)})`} className={input} /><ConfirmButton message="Estornar este pagamento? Esta ação envia a devolução do dinheiro ao meio de pagamento.">Estornar</ConfirmButton></div></form>}
        {openExceptions.length === 0 && !cpChargeAction && o.status !== "awaiting_payment" && !(summary && summary.availableCents > 0) && summary?.refundChannel !== "provider_panel" && <p className="text-sm text-slate-500">Nenhuma ação de pagamento disponível nesta situação.</p>}
      </div>}
      {refunds.length > 0 && <ul className="mt-3 space-y-2 text-sm" aria-label="Estornos">{refunds.map((x) => <RefundEntry key={x.id} x={x} canVerify={canRefund} verifyAction={verifyRefundAction} reviewAction={recordUnknownRefundReviewAction} back={`/admin/pedidos/${o.id}`}>
        {x.status === "manual_pending" ? <span className="text-slate-500">(confirme no pós-venda)</span> : null}</RefundEntry>)}</ul>}
      <ObservedRefunds items={observed} canEdit={canRefund} noteAction={observedRefundNoteAction} back={`/admin/pedidos/${o.id}`} />
    </Section>

    {pickup ? null : <Section title="Expedição" anchorId="expedicao">
      {shipment ? <p className="mb-3 text-sm">{shipment.provider} · {shipment.serviceName} · {shipment.trackingCode ?? "sem rastreio"} · {labelFor(shipmentStatusLabels, shipment.status).label}
        {o.canSeeCost && shipment.costCents != null && <span className="block text-xs opacity-60">custo real do envio {formatBRL(shipment.costCents)}</span>}
        <span className="block text-xs opacity-70">{shipment.trackingProvider ? `Rastreio automático: ${shipment.trackingProvider} · última sincronização ${fmtD(shipment.trackingSyncedAt)}` : "Sem rastreio automático."}</span></p> : <p className="mb-3 text-sm opacity-60">Ainda não expedido.</p>}
      {shipment?.trackingError && <Alert kind="warn">{TRACKING_ERROR_LABEL[shipment.trackingError as TrackingErrorCode] ?? "Falha na última atualização do rastreio."} O cliente continua vendo o último estado válido.</Alert>}
      {events.length > 0 && <ol className="mb-3 space-y-1 text-sm" aria-label="Eventos de rastreio">{events.map((e, i) => <li key={i}><span className="opacity-60">{fmtD(e.occurredAt)}</span> — {TRACKING_EVENT_LABEL[e.status as TrackingEventStatus] ?? e.status}{e.location ? ` · ${e.location}` : ""}</li>)}</ol>}
      {canWrite && shipment?.trackingProvider && shipment.trackingCode && <form action={refreshTrackingAction} className="mb-3 grid gap-2"><input type="hidden" name="kind" value="shipment" /><input type="hidden" name="id" value={shipment.id} /><input type="hidden" name="back" value={`/admin/pedidos/${o.id}`} /><ImpactPanel action="tracking.refresh" /><button className={`${btnGhost} justify-self-start`}>Atualizar rastreio</button></form>}
      {volumes && <LabelPricePanel orderId={o.id} quote={labelPriceAction}
        suggestion={suggestBox(o.items.map((i) => ({ quantity: i.quantity, volume: volumes[i.id] ?? null })))}
        missing={[...new Set(o.items.filter((i) => !volumes[i.id]).map((i) => i.nameSnapshot))]} />}
      {labelData && <ShipmentLabelPanel data={labelData} />}
      {canWrite && hold && <Alert kind="warn">{SHIPPING_HOLD_MESSAGE}</Alert>}
      {canWrite && stockBlocked && <Alert kind="warn">{STOCK_EXCEPTION_BLOCK}</Alert>}
      {/* revisão do #59 (B6): cada painel só quando o serviço aceita — salvar com o pedido pago, em preparação ou enviado;
          "marcar como enviado" só com a transição possível (pedido em preparação) */}
      {canWrite && !hold && !stockBlocked && (canSaveShipment || canTransition(o.status, "shipped")) && <div className="mb-3 grid gap-2 md:grid-cols-2">
        {canSaveShipment && <ImpactPanel action="order.shipment_save" />}
        {canTransition(o.status, "shipped") && <div className="grid content-start gap-1"><p className="text-xs font-medium">Com “marcar como enviado” marcado, também:</p><ImpactPanel action="order.ship" compact /></div>}
      </div>}
      {canWrite && !hold && !stockBlocked && <form action={shipmentAction} className="flex flex-wrap items-end gap-2"><H />
        <label className="text-xs">Transportadora<input name="provider" required defaultValue={shipment?.provider ?? ""} className={input} /></label>
        <label className="text-xs">Serviço<input name="serviceName" required defaultValue={shipment?.serviceName ?? ""} className={input} /></label>
        <label className="text-xs">Rastreio<input name="trackingCode" defaultValue={shipment?.trackingCode ?? ""} className={input} /></label>
        {trackers.length > 0 && <label className="text-xs">Rastreio automático<select name="trackingProvider" defaultValue={shipment?.trackingProvider ?? ""} className={input}><option value="">Nenhum</option>{trackers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        <label className="text-xs">Custo real (R$)<input name="costCents" defaultValue={shipment?.costCents != null ? (shipment.costCents / 100).toFixed(2).replace(".", ",") : ""} className={input} /></label>
        <label className="text-xs"><input type="checkbox" name="markShipped" /> marcar como enviado</label>
        <button className={btnGhost}>Salvar expedição</button></form>}
    </Section>}

    {canWrite && !pickup && <Section title="Situação" anchorId="situacao">
      {stockBlocked ? <p className="text-sm text-ad-danger">{STOCK_EXCEPTION_BLOCK}</p> :
      <div className="grid gap-3 md:grid-cols-2">{ADMIN_MOVABLE.filter((s) => s !== o.status && canTransition(o.status, s)).map((s) => (
        <form key={s} action={changeStatusAction} className="grid content-start gap-2"><H /><input type="hidden" name="status" value={s} />
          <ImpactPanel action={STEP_IMPACT[s as keyof typeof STEP_IMPACT]} />
          <div>{s === "delivered"
          ? <ConfirmButton variant="secondary" message="Confirmar que o cliente recebeu o pedido? Use quando o envio não tiver rastreamento automático. Fica registrado em seu nome.">{LABEL[s]}</ConfirmButton>
          : <button className={btn}>{LABEL[s]}</button>}</div></form>))}
        {ADMIN_MOVABLE.filter((s) => s !== o.status && canTransition(o.status, s)).length === 0 && <span className="text-sm opacity-60">Nenhuma mudança disponível neste status.</span>}</div>}
    </Section>}

    {/* "Falar com o cliente": a conversa deste pedido (nada aqui muda o pedido, o pagamento ou o estoque) */}
    <StaffConversationPanel user={user} entity={{ kind: "order", id: o.id }} />

    <Section title="Observação interna (não vai para o cliente)">
      {canWrite ? <form action={noteAction}><H /><textarea name="note" rows={3} aria-label="Observação interna" defaultValue={o.notesInternal ?? ""} className={cn(input, "h-auto py-2 sm:h-auto")} /><button className={`${btnGhost} mt-2`}>Salvar</button></form> : <p className="text-sm">{o.notesInternal ?? "—"}</p>}
      {o.notesCustomer && <p className="mt-3 text-sm"><b>Observação do cliente:</b> {o.notesCustomer}</p>}
    </Section>

    <Section title="Histórico">
      {/* L3: frase em português (orderHistoryLabel); código sem tradução segura continua como código — e quebra em qualquer ponto (sem rolagem lateral) */}
      <ul className="space-y-1.5 text-sm">{o.history.map((h) => (<li key={h.id} className="flex flex-wrap gap-x-2"><span className="tabular-nums text-xs text-ad-muted">{h.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span><span className="min-w-0 [overflow-wrap:anywhere]">{orderHistoryLabel(h.action)}</span></li>))}</ul>
    </Section>
  </div>);
}
