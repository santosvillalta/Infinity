import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, ClipboardList, CreditCard, Headset, Info, MapPin, Truck } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { getCustomerOrderDetail } from "@/modules/customers/customer-account.service";
import { storeContact } from "@/modules/catalog/catalog.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { REASONS, afterSalesConfig } from "@config/after-sales";
import { DocumentsBlock, OrderSteps, OrderTimeline, StatusBadge, dateBR } from "@/components/store/account/order-ui";
import { AfterSalesActions, ReturnHowTo, SupportBox, TrackingBox } from "@/components/store/account/after-sales-ui";
import { PhotoUpload } from "@/components/store/account/photo-upload";
import { ReturnCard } from "@/components/store/account/returns-ui";
import { ReturnNotice } from "@/components/store/product/return-notice";
import { NotAccessible } from "@/components/store/account/not-accessible";
import { ItemThumb } from "@/components/store/account/item-thumb";
import { openCaseForOrder } from "@/modules/support/support.service";
import { shippingPriceLabel } from "@/components/store/product/purchase-model";
import { formatBRL } from "@/lib/money";
import { eachText } from "@/modules/partners/partner-price";
import { PartnerPriceTag } from "@/components/store/partner/partner-price-tag";
import { pickupAddressForOrder, pickupCardForOrder } from "@/modules/pickup-express";
import { PickupAddressCard, PickupExpressCard } from "@/components/store/pickup-express/pickup-express-card";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pedido", robots: { index: false } };

const card = "rounded-2xl border border-st-line bg-st-surface p-5";

/**
 * Central do pós-compra (24B.3). Ordem: o que está acontecendo → andamento → pagamento/entrega → itens e valores →
 * endereço → documentos → solicitações → ajuda. Pedido de outra conta (ou inexistente) → mesma mensagem, sem revelar o caso.
 */
export default async function AccountOrderDetail({ params }: { params: Promise<{ numero: string }> }) {
  const { numero } = await params;
  const me = await requireCustomer(`/minha-conta/pedidos`);
  const [o, contact, openCase] = await Promise.all([getCustomerOrderDetail(me.id, numero), storeContact(), openCaseForOrder(me.id, numero)]);
  if (!o) return <NotAccessible title="Não foi possível acessar este pedido." hint="Confira o número ou veja a lista dos seus pedidos." backHref="/minha-conta/pedidos" backLabel="Meus pedidos" me={me} />;
  try { await recordServerEvent(await analyticsContext({ create: false }), { type: "customer_order_opened" }); } catch { /* não bloqueia */ }
  const v = o.values; const a = o.address;
  const activeReq = o.afterSalesRequests.find((r) => r.active) ?? null;
  // R-87: pedido feito sem entrar na conta — a conta não prova quem comprou: nem código nem endereço por aqui, só pela página do pedido (permissão ou código no e-mail)
  const [pickupCard, pickupAddr] = o.placedWithoutAccount ? [null, null] : await Promise.all([pickupCardForOrder(o.id), pickupAddressForOrder(o.id)]);

  return (<div className="grid grid-cols-[minmax(0,1fr)] gap-6">
    <Link href="/minha-conta/pedidos" className="-mb-2 inline-flex min-h-10 w-fit items-center gap-1 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Meus pedidos</Link>

    {/* ===== o que está acontecendo ===== */}
    <header className="grid gap-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">Pedido #{o.number}</h1>
          <p className="text-st-muted">Feito em {dateBR(o.placedAt, true)}</p></div>
        <StatusBadge label={o.headline.label} tone={o.headline.tone} size="lg" />
      </div>
      <p className="text-base">{o.nextInfo}</p>
    </header>

    {/* R-87 (B revisada): pedido feito sem entrar na conta — a conta não prova quem comprou */}
    {o.placedWithoutAccount && <div className="rounded-2xl border border-st-line-strong bg-st-soft p-4 text-sm" data-testid="pedido-sem-conta">
      <p className="font-medium">Pedido feito sem entrar na conta, com o e-mail desta conta.</p>
      <p className="mt-1 text-st-muted">Por segurança, o endereço, a observação e a nota fiscal não aparecem aqui. O pagamento é feito pela página do pedido, aberta com um código enviado ao e-mail da compra. Cancelamento e devolução continuam disponíveis abaixo.</p>
      {/* revisão do PR #38 (M-1): caminho para pagar — a sessão não abre a página do pedido marcado; o código abre */}
      {o.orderStatus === "awaiting_payment" && !o.chargeHeld && <Link href={`/meus-pedidos?numero=${o.number}`} className="st-btn st-btn-primary mt-3 min-h-11">Pagar este pedido<ArrowRight className="h-4 w-4" aria-hidden /></Link>}
    </div>}

    {pickupCard && <PickupExpressCard card={pickupCard} whatsappUrl={contact.whatsappUrl} />}
    {pickupAddr && <PickupAddressCard address={pickupAddr} />}
    {o.action && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400 bg-amber-50 p-4 text-amber-950 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100">
      <p className="flex items-start gap-2 text-sm"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span><b>{o.action.label}.</b> {o.action.hint}</span></p>
      <Link href={`/pedido/${o.id}`} className="st-btn st-btn-primary min-h-11">Ver e pagar</Link></div>}
    {o.returns[0] && !o.returns[0].cancelled && <div className="flex items-start gap-2 rounded-2xl border border-st-line-strong bg-st-soft p-4 text-sm" data-testid="devolucao-destaque">
      <ClipboardList className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p><b>{o.returns[0].label}.</b> {o.returns[0].status === "authorized" && !o.returns[0].shipment ? "O próximo passo depende de você: enviar o produto de volta." : o.returns[0].hint} <a href="#pos-venda" className="ui-link">Ver devolução</a></p></div>}
    {activeReq && !o.returns[0] && <div className="flex items-start gap-2 rounded-2xl border border-st-line-strong bg-st-soft p-4 text-sm">
      <ClipboardList className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p><b>{activeReq.typeLabel}: {activeReq.statusLabel.toLowerCase()}.</b> {activeReq.statusHint} <a href="#pos-venda" className="ui-link">Ver solicitação</a></p></div>}

    {/* ===== andamento ===== */}
    <section aria-labelledby="andamento-t" className={card}>
      <h2 id="andamento-t" className="mb-4 text-lg font-semibold">Andamento</h2>
      <OrderSteps steps={o.steps} />
      <div className="mt-5 border-t border-st-line pt-5"><h3 className="mb-3 text-sm font-semibold">Histórico</h3><OrderTimeline events={o.timeline} />
        <p className="mt-3 text-xs text-st-muted">Só aparecem aqui fatos registrados, com a data em que aconteceram.</p></div>
    </section>

    {/* ===== pagamento e entrega ===== */}
    <div className="grid gap-6 md:grid-cols-2">
      <section aria-labelledby="pag-t" className={card}>
        <h2 id="pag-t" className="flex items-center gap-2 text-lg font-semibold"><CreditCard className="h-5 w-5" aria-hidden />Pagamento</h2>
        <dl className="mt-3 grid gap-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-st-muted">Situação</dt><dd className="font-medium">{o.payment.label}</dd></div>
          {o.payment.method && <div className="flex justify-between gap-3"><dt className="text-st-muted">Forma</dt><dd>{o.payment.method}</dd></div>}
          <div className="flex justify-between gap-3"><dt className="text-st-muted">Valor</dt><dd className="tabular-nums">{formatBRL(o.paymentAmountCents ?? v.totalCents)}</dd></div>
        </dl>
        {o.action && <Link href={`/pedido/${o.id}`} className="st-btn st-btn-primary mt-4 min-h-11 w-full sm:w-auto">Ver e pagar</Link>}
      </section>
      <section id="entrega" aria-labelledby="ent-t" className={`${card} scroll-mt-24`}>
        <h2 id="ent-t" className="flex items-center gap-2 text-lg font-semibold"><Truck className="h-5 w-5" aria-hidden />Entrega</h2>
        <dl className="mt-3 grid gap-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-st-muted">Situação</dt><dd className="font-medium">{o.delivery.label}</dd></div>
          {o.shippingMethod && <div className="flex justify-between gap-3"><dt className="text-st-muted">Modalidade</dt><dd className="text-right">{o.shippingMethod}</dd></div>}
          {o.deadline && <div className="text-st-muted">{o.deadline}</div>}
        </dl>
        {o.tracking ? <div className="mt-4"><TrackingBox code={o.tracking.code} provider={o.tracking.provider} service={o.tracking.service} url={o.tracking.url} events={o.tracking.events} lastSyncAt={o.tracking.lastSyncAt} /></div>
          : ["awaiting_payment", "paid", "preparing"].includes(o.orderStatus) ? <p className="mt-3 text-sm text-st-muted">O código de rastreio aparece aqui quando o pedido for postado.</p>
          : ["shipped", "delivered"].includes(o.orderStatus) ? <p className="mt-3 text-sm text-st-muted">Este envio não tem código de rastreio registrado.</p> : null}
      </section>
    </div>

    {/* ===== itens, valores e endereço ===== */}
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-labelledby="itens-t" className={card}>
        <h2 id="itens-t" className="mb-3 text-lg font-semibold">Itens</h2>
        <ul className="grid gap-3">{o.items.map((i, n) => (<li key={n} className="flex items-center justify-between gap-3 text-sm">
          <ItemThumb thumb={i.thumb} size="md" />
          <span className="min-w-0 flex-1"><span className="block font-medium">{i.name}</span><span className="block text-st-muted">{i.qty}{i.units ? ` · ${i.units}` : ""}</span>
            {i.quantity > 1 && <span className="block text-xs text-st-muted">{i.partnerPrice ? eachText(i.partnerPrice.finalCents, i.quantity, i.packQty > 1 ? "pacote" : "unidade") : <>{formatBRL(i.unitPriceCents)} por {i.packQty > 1 ? "pacote" : "unidade"}</>}</span>}</span>
          <span className="shrink-0 text-right tabular-nums">{i.partnerPrice ? <PartnerPriceTag price={i.partnerPrice} size="line" /> : formatBRL(i.totalCents)}</span></li>))}</ul>
        <dl className="mt-4 grid gap-1.5 border-t border-st-line pt-4 text-sm">
          <div className="flex justify-between gap-3"><dt>Produtos</dt><dd className="tabular-nums">{formatBRL(v.subtotalCents)}</dd></div>
          {v.discountCents > 0 && <div className="flex justify-between gap-3 text-green-700 dark:text-green-400"><dt>{v.discountLabel}</dt><dd className="tabular-nums">−{formatBRL(v.discountCents)}</dd></div>}
          <div className="flex justify-between gap-3"><dt>Frete</dt><dd className="tabular-nums">{v.shippingStatus ? shippingPriceLabel({ priceLabel: v.shippingLabel, priceCents: v.shippingCents, priceStatus: v.shippingStatus as "quoted" | "free" | "not_quoted" }) : formatBRL(v.shippingCents)}</dd></div>
          <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-st-line pt-3"><dt className="font-semibold">Total</dt><dd className="text-xl font-semibold tabular-nums">{formatBRL(v.totalCents)}</dd></div>
        </dl>
        <p className="mt-3 flex items-start gap-1.5 text-xs text-st-muted"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Nomes, embalagens e preços como estavam no momento da compra.</p>
      </section>
      <div className="grid content-start gap-6">
        {a && <section aria-labelledby="end-t" className={`${card} text-sm`}>
          <h2 id="end-t" className="flex items-center gap-2 text-lg font-semibold"><MapPin className="h-5 w-5" aria-hidden />Endereço de entrega</h2>
          <p className="mt-2">{a.recipient}</p>
          <p className="text-st-muted">{a.street}, {a.number}{a.complement ? ` — ${a.complement}` : ""}<br />{a.district} · {a.city}/{a.state}<br />CEP {a.zip.replace(/^(\d{5})(\d{3})$/, "$1-$2")}</p>
          <p className="mt-2 text-xs text-st-muted">Endereço informado na compra. Para alterar, fale com o atendimento antes do envio.</p>
        </section>}
        {!o.placedWithoutAccount && <DocumentsBlock docs={o.documents} />}
      </div>
    </div>

    {/* ===== pós-venda ===== */}
    {(o.afterSalesRequests.length > 0 || o.eligibility.cancel.allowed || o.eligibility.return.allowed) && <section id="pos-venda" aria-labelledby="pv-t" className={`${card} scroll-mt-24`}>
      <h2 id="pv-t" className="flex items-center gap-2 text-lg font-semibold"><ClipboardList className="h-5 w-5" aria-hidden />Cancelamento e devolução</h2>
      {o.afterSalesRequests.length > 0 && <ul className="mt-3 grid gap-3">{o.afterSalesRequests.map((r) => (<li key={r.id} className="rounded-xl border border-st-line p-4 text-sm">
        <p className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{r.typeLabel} · {r.reasonLabel}</span><StatusBadge label={r.statusLabel} tone={r.status === "rejected" ? "neutral" : r.status === "approved" || r.status === "completed" ? "success" : "info"} /></p>
        <p className="mt-1 text-st-muted">{r.statusHint}</p>
        <ol className="mt-2 grid gap-1 text-xs text-st-muted">{r.history.map((h, n) => <li key={n}>{dateBR(h.at, true)} — {h.label}</li>)}</ol>
        {r.type === "return" && r.beforeDelivery && r.active && <div className="mt-1"><ReturnHowTo /></div>}
        {r.photos.length > 0 && <ul className="mt-3 flex flex-wrap gap-2" aria-label="Fotos enviadas">{r.photos.map((p) => <li key={p.id}><a href={p.href} target="_blank" rel="noopener" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- foto PRIVADA do próprio cliente, servida pela rota com dono */}
          <img src={p.href} alt="Foto enviada por você" className="h-16 w-16 rounded-lg object-cover" loading="lazy" /></a></li>)}</ul>}
        {r.canAddPhotos && <PhotoUpload requestId={r.id} remaining={o.photoLimit - r.photos.length} />}
      </li>))}</ul>}
      {o.returns.length > 0 && <div className="mt-4 grid gap-3"><h3 className="text-base font-semibold">Devolução</h3>{o.returns.map((r) => <ReturnCard key={r.id} r={r} instructions={o.returnInstructions} orderNumber={o.number} />)}</div>}
      {o.otherRefunds.length > 0 && <ul className="mt-4 grid gap-1 text-sm" aria-label="Reembolso">{o.otherRefunds.map((x, n) => <li key={n} className="font-medium">{x.label}: {formatBRL(x.amountCents)} <span className="font-normal text-st-muted">· {dateBR(x.at, true)}</span></li>)}</ul>}
      <div className="mt-4"><AfterSalesActions orderNumber={o.number} cancel={o.eligibility.cancel} ret={o.eligibility.return} reasons={{ cancel: REASONS.cancel, return: REASONS.return }} /></div>
      <p className="mt-3 text-xs text-st-muted">Solicitar não cancela, não estorna e não devolve nada sozinho: cada pedido é analisado pela nossa equipe.</p>
    </section>}

    {/* ===== ajuda ===== */}
    <section aria-labelledby="ajuda-t" className="rounded-2xl bg-st-soft p-5">
      <h2 id="ajuda-t" className="flex items-center gap-2 text-lg font-semibold"><Headset className="h-5 w-5" aria-hidden />Precisa de ajuda com este pedido?</h2>
      <div className="mt-3"><SupportBox orderNumber={o.number} topics={afterSalesConfig.supportTopics} email={contact.email} whatsappUrl={contact.whatsappUrl} openCase={openCase} /></div>
    </section>
    <ReturnNotice policyHref="/institucional/trocas" />
  </div>);
}
