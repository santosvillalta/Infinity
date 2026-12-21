import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { optedOutByBrowser } from "@/modules/analytics/collect";
import { CONSENT_COOKIE, adsConsentState } from "@/modules/conversion-measurement/consent";
import { purchaseConversionFor } from "@/modules/conversion-measurement/ads.service";
import { PurchaseConversionEvent } from "@/components/store/ads/google-ads-tag";
import { ArrowRight, CheckCircle2, Clock, Mail, UserRound } from "lucide-react";
import { currentCustomer } from "@/lib/customer-session";
import { canAccessOrder, parseOwnedOrders, ORDERS_COOKIE } from "@/modules/orders/order-access";
import { getOrderConfirmation } from "@/modules/checkout/checkout.service";
import { PartnerPriceTag } from "@/components/store/partner/partner-price-tag";
import { orderDiscountLabel, orderPartnerLines } from "@/modules/partners/partner-rules";
import { storeContact } from "@/modules/catalog/catalog.service";
import { getPublicPaymentState, directChargeReady } from "@/modules/payments/payments.service";
import { PaymentBox } from "@/components/store/payment-box";
import { CheckoutProBox } from "@/components/store/checkout-pro-box";
import { getCheckoutProPublicState } from "@/modules/payments/checkout-sessions.service";
import { ReturnNotice } from "@/components/store/product/return-notice";
import { deliveryPromise, etaLabel, formatZipInput, shippingPriceLabel } from "@/components/store/product/purchase-model";
import { formatBRL } from "@/lib/money";
import { orderLinkAfterSalesView } from "@/modules/after-sales/after-sales.service";
import { AfterSalesActions, ReturnHowTo } from "@/components/store/account/after-sales-ui";
import { StatusBadge, dateBR } from "@/components/store/account/order-ui";
import { REASONS } from "@config/after-sales";
import { requestOrderAfterSalesAction } from "./actions";
import { ReturnCard } from "@/components/store/account/returns-ui";
import { FiscalNotice } from "@/components/store/fiscal-notice";
import { EntityConversation } from "@/components/store/account/entity-conversation";
import { afterSalesConversationsForCustomer, getEntityConversationForCustomer } from "@/modules/support/support.service";
import { pickupAddressForOrder, pickupCardForOrder } from "@/modules/pickup-express";
import { PickupAddressCard, PickupExpressCard } from "@/components/store/pickup-express/pickup-express-card";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pedido criado", robots: { index: false } };

/** Confirmação: só LEITURA (recarregar não cria pedido nem cobrança). Valores do pedido gravado — nunca recalculados aqui. */
export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pagamento?: string; retorno?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { pagamento, retorno } = await searchParams;
  const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
  const me = await currentCustomer();
  // só o UUID não basta: pedido criado/comprovado (código) neste navegador, ou conta dona do pedido (24B.2)
  if (!(await canAccessOrder(id, { ownedOrderIds: owned, customerId: me?.id ?? null }))) redirect("/meus-pedidos");
  const inAccount = !!me && (await canAccessOrder(id, { customerId: me.id }));
  // retirada expressa e "Retirar na loja": código e endereço só depois daqui (acesso provado acima) e só com o pagamento aprovado (a regra está no módulo)
  const [pickupCard, pickupAddr] = await Promise.all([pickupCardForOrder(id), pickupAddressForOrder(id)]);
  // R-220 (medição dos anúncios do Google): só LEITURA do status; o evento só existe com a medição ligada, consentimento "Aceitar" E pagamento aprovado
  const adsConsent = adsConsentState((await cookies()).get(CONSENT_COOKIE)?.value, optedOutByBrowser(await headers())).consent;
  const [order, contact, payment, checkoutPro, pv, conv, pvConvs, adsEvent] = await Promise.all([getOrderConfirmation(id), storeContact(), getPublicPaymentState(id), getCheckoutProPublicState(id),
    // R-87: pós-venda pela permissão do pedido (quem comprou sem conta); quem está na conta dona usa a conta
    inAccount ? Promise.resolve(null) : orderLinkAfterSalesView({ ownedOrderIds: owned, customerId: me?.id ?? null }, id),
    // "Falar com o cliente": a conversa da loja sobre ESTE pedido, com o mesmo acesso da página (abrir marca como lida)
    getEntityConversationForCustomer({ kind: "order", orderId: id }, { order: { ownedOrderIds: owned, customerId: me?.id ?? null } }),
    // parte 2: conversas da loja sobre as SOLICITAÇÕES de pós-venda deste pedido (mesmo acesso da página)
    afterSalesConversationsForCustomer(id, { order: { ownedOrderIds: owned, customerId: me?.id ?? null } }),
    purchaseConversionFor(id, adsConsent).catch(() => null)]);   // qualquer falha = sem evento; a página do pedido nunca cai por causa da medição
  const gatewayReady = directChargeReady();                     // cobrança direta: só se ligada E configurada
  if (!order) notFound();
  const addr = order.shippingAddress as Record<string, string>;
  const shipping = order.shippingSelected as { provider?: string; displayName?: string; costCents?: number; priceStatus?: "quoted" | "free" | "not_quoted"; etaDays?: number | null; estimated?: boolean; dispatchDays?: number | null; priceLabel?: string | null } | null;
  const at = (d: Date) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  return (<div className="mx-auto max-w-2xl">
    {adsEvent && <PurchaseConversionEvent {...adsEvent} />}
    <p className="flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-400"><CheckCircle2 className="h-5 w-5" aria-hidden />Pedido confirmado.</p>
    <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Pedido nº {order.number} recebido</h1>
    {/* Como vou acompanhar? — só canais que existem de fato. WhatsApp NÃO envia atualizações hoje (sem integração oficial). */}
    <p className="mt-2 flex items-start gap-2 text-st-muted"><Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />As atualizações importantes deste pedido são enviadas para o e-mail informado na compra.</p>
    {/* retirada expressa: no topo (desenho 3a) — quem está com o motorista a caminho não pode rolar a página atrás do código */}
    {pickupCard && <PickupExpressCard card={pickupCard} whatsappUrl={contact.whatsappUrl} />}
    {inAccount
      ? <Link href={`/minha-conta/pedidos/${order.number}`} className="st-btn st-btn-secondary mt-4 min-h-11"><UserRound className="h-4 w-4" aria-hidden />Acompanhar na minha conta<ArrowRight className="h-4 w-4" aria-hidden /></Link>
      : <div className="mt-4 rounded-2xl border border-st-line bg-st-surface p-4 sm:p-5">
        {/* revisão do PR #38 (M-3): nada de prometer "pagamento, envio e documentos" na conta — pedido feito sem conta aparece lá marcado */}
        <p className="font-semibold">Acompanhe este pedido</p>
        <p className="mt-1 text-sm text-st-muted">Esta página fica disponível neste navegador. Em outro aparelho, abra pelo <Link href={`/meus-pedidos?numero=${order.number}`} className="ui-link">Meus pedidos</Link>, com o número do pedido e um código enviado ao e-mail da compra.</p>
        {!me && <Link href="/criar-conta?voltar=/minha-conta/pedidos" className="st-btn st-btn-secondary mt-3 min-h-11">Criar conta para os próximos pedidos<ArrowRight className="h-4 w-4" aria-hidden /></Link>}
        {/* R-87 (lei): cancelamento, troca e devolução também por aqui, sem conta — pela permissão deste pedido */}
        <p className="mt-3 text-sm text-st-muted">Cancelamento, troca ou devolução: você pode pedir <a href="#pos-venda" className="ui-link">aqui mesmo, nesta página</a>, sem criar conta.</p>
      </div>}
    {contact.whatsappUrl && <p className="mt-3 text-sm text-st-muted">Dúvidas? <a className="ui-link" href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer">fale conosco</a>.</p>}
    {order.reservationExpiresAt && <p className="mt-3 inline-flex items-center gap-2 rounded-xl bg-st-soft px-3.5 py-2 text-sm"><Clock className="h-4 w-4" aria-hidden />Itens separados até {at(order.reservationExpiresAt)}.</p>}

    {/* Checkout Pro: só com a integração LIGADA ou com sessão já existente e o pedido ainda aguardando pagamento; senão, o fluxo atual */}
    {order.status === "awaiting_payment" && (checkoutPro.enabled || checkoutPro.session)
      ? <CheckoutProBox orderId={order.id} session={checkoutPro.session} enabled={checkoutPro.enabled} whatsappUrl={contact.whatsappUrl} totalCents={order.totalCents} returned={retorno === "mp"} lastAttemptFailed={checkoutPro.lastAttemptFailed} chargeInProgress={checkoutPro.chargeInProgress} />
      : <PaymentBox email={null} orderId={order.id} status={order.status} payment={payment} gatewayReady={gatewayReady} whatsappUrl={contact.whatsappUrl} totalCents={order.totalCents} preferred={pagamento ?? null} />}

    {conv && <EntityConversation conv={conv} kind="order" number={order.number} endpoint={`/pedido/${order.id}/conversa`} fields={{}} />}

    <section aria-labelledby="itens-t" className="mt-4 rounded-2xl border border-st-line bg-st-surface p-5 text-sm">
      <h2 id="itens-t" className="mb-3 text-lg font-semibold">Itens</h2>
      <ul className="grid gap-2.5">{order.items.map((i, n) => { const deal = orderPartnerLines(order, order.items.map((x) => x.totalCents))[n]; return (<li key={n} className="flex justify-between gap-3">
        <span className="min-w-0"><span className="block font-medium">{i.nameSnapshot}</span>
          <span className="block text-st-muted">{i.packQtySnapshot > 1 ? `${i.quantity} ${i.quantity === 1 ? "pacote" : "pacotes"} de ${i.offerLabelSnapshot} · ${(i.quantity * i.packQtySnapshot).toLocaleString("pt-BR")} unidades` : `${i.quantity} ${i.quantity === 1 ? "unidade" : "unidades"}`}</span></span>
        <span className="shrink-0 text-right tabular-nums">{deal ? <PartnerPriceTag price={deal} size="line" /> : formatBRL(i.totalCents)}</span></li>); })}</ul>
      <dl className="mt-4 grid gap-1.5 border-t border-st-line pt-4">
        <div className="flex justify-between gap-3"><dt>Produtos</dt><dd className="tabular-nums">{formatBRL(order.subtotalCents)}</dd></div>
        {order.discountCents > 0 && <div className="flex justify-between gap-3 text-green-700 dark:text-green-400"><dt>{orderDiscountLabel(order)}</dt><dd className="tabular-nums">−{formatBRL(order.discountCents)}</dd></div>}
        <div className="flex justify-between gap-3"><dt>Entrega · {shipping?.displayName ?? "A combinar"}</dt><dd className="tabular-nums">{shipping?.priceStatus ? shippingPriceLabel({ priceCents: order.shippingCents, priceStatus: shipping.priceStatus, priceLabel: shipping.priceLabel }) : formatBRL(order.shippingCents)}</dd></div>
        {/* R-183: o prazo prometido na revisão (despacho + transporte), gravado no pedido; pedido antigo sem despacho não mostra linha nova */}
        {/* B6/B8 da revisão do #190: só enquanto o prazo ainda corre (enviado → só o transporte; entregue/cancelado/estornado → nada); `div`, não `p`, dentro do `dl` */}
        {shipping?.dispatchDays && !["delivered", "cancelled", "refunded"].includes(order.status) ? <div className="text-sm text-st-muted">Prazo: {order.status === "shipped"
          ? etaLabel(shipping.etaDays ?? null, true) ?? "informado no rastreio"
          : deliveryPromise(shipping.dispatchDays, shipping.etaDays ?? null, shipping.estimated ?? false, shipping.provider === "pickup")}</div> : null}
        <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-st-line pt-3"><dt className="font-semibold">Total</dt><dd className="text-xl font-semibold tabular-nums">{formatBRL(order.totalCents)}</dd></div>
      </dl>
      <FiscalNotice whatsappUrl={contact.whatsappUrl} className="mt-4 border-t border-st-line pt-4" />
    </section>

    {pickupAddr && <PickupAddressCard address={pickupAddr} />}
    {shipping?.provider === "pickup" && !pickupAddr && order.status === "awaiting_payment" && <p className="mt-4 rounded-2xl border border-st-line bg-st-surface p-5 text-sm">O endereço de retirada aparece aqui depois do pagamento aprovado.</p>}
    <section aria-labelledby="entrega-t" className="mt-4 rounded-2xl border border-st-line bg-st-surface p-5 text-sm">
      <h2 id="entrega-t" className="mb-1 text-lg font-semibold">Entrega</h2>
      <p>{addr.recipient}</p>
      <p className="text-st-muted">{addr.street}, {addr.number}{addr.complement ? ` — ${addr.complement}` : ""} · {addr.district} · {addr.city}/{addr.state} · CEP {formatZipInput(addr.zip ?? "")}</p>
    </section>
    {pv && (pv.requests.length > 0 || pv.returns.length > 0 || pv.otherRefunds.length > 0 || pv.cancel.allowed || pv.ret.allowed) && <section id="pos-venda" aria-labelledby="pv-t" className="mt-4 scroll-mt-24 rounded-2xl border border-st-line bg-st-surface p-5 text-sm" data-testid="pos-venda-pedido">
      <h2 id="pv-t" className="text-lg font-semibold">Cancelamento, troca e devolução</h2>
      <p className="mt-1 text-st-muted">Você pode desistir da compra em até 7 dias do recebimento, sem precisar justificar. A solicitação vai para análise da nossa equipe e a resposta chega no e-mail da compra.</p>
      {pv.requests.length > 0 && <ul className="mt-3 grid gap-3">{pv.requests.map((r) => (<li key={r.id} className="rounded-xl border border-st-line p-4">
        <p className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{r.typeLabel} · {r.reasonLabel}</span><StatusBadge label={r.statusLabel} tone={r.status === "rejected" ? "neutral" : r.status === "approved" || r.status === "completed" ? "success" : "info"} /></p>
        <p className="mt-1 text-st-muted">{r.statusHint}</p>
        <ol className="mt-2 grid gap-1 text-xs text-st-muted">{r.history.map((h, n) => <li key={n}>{dateBR(h.at, true)} — {h.label}</li>)}</ol>
        {r.type === "return" && r.beforeDelivery && r.active && <div className="mt-1"><ReturnHowTo /></div>}
      </li>))}</ul>}
      {/* revisão do PR #38 (M-2): devolução autorizada — etapa, instruções e etiqueta também aqui (sem conta, sem impasse) */}
      {pv.returns.length > 0 && <div className="mt-4 grid gap-3"><h3 className="text-base font-semibold">Devolução</h3>{pv.returns.map((r) => <ReturnCard key={r.id} r={r} instructions={pv.returnInstructions} supportHref="/institucional/contato" />)}</div>}
      {pv.otherRefunds.length > 0 && <ul className="mt-4 grid gap-1" aria-label="Reembolso">{pv.otherRefunds.map((x, n) => <li key={n} className="font-medium">{x.label}: {formatBRL(x.amountCents)} <span className="font-normal text-st-muted">· {dateBR(x.at, true)}</span></li>)}</ul>}
      <div className="mt-4"><AfterSalesActions orderNumber={pv.orderNumber} cancel={pv.cancel} ret={pv.ret} reasons={{ cancel: REASONS.cancel, return: REASONS.return }} submit={requestOrderAfterSalesAction.bind(null, order.id)} /></div>
    </section>}
    {pvConvs.map((x) => <EntityConversation key={x.requestId} conv={x.conv} kind="order" number={order.number} afterSales={x.typeLabel} anchor={`conversa-pv-${x.requestId.slice(0, 8)}`}
      endpoint={`/pedido/${order.id}/conversa`} fields={{ requestId: x.requestId }} />)}
    <div className="mt-4"><ReturnNotice policyHref="/institucional/trocas" /></div>
    <Link href="/c" className="mt-6 inline-flex min-h-10 items-center text-sm text-st-muted hover:text-st-ink"><span className="st-link py-0.5">Continuar comprando</span></Link>
  </div>);
}
