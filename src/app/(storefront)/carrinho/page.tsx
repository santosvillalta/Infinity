import { minimumBasis } from "@/modules/cart/order-minimum";
import Link from "next/link";
import { ArrowRight, ImageOff, Info, Search, ShoppingBag, Truck } from "lucide-react";
import { getCart, type CartLine } from "@/modules/cart/cart.service";
import { readCartToken } from "@/modules/cart/cart.session";
import { pickupExpressPublic } from "@/modules/pickup-express";
import { PickupCartCheck } from "@/components/store/pickup-express/pickup-cart-check";
import { currentCustomer } from "@/lib/customer-session";
import { formatBRL } from "@/lib/money";
import { CouponBox } from "@/components/store/coupon-box";
import { TrackEvent } from "@/components/store/track-event";
import { CartLineControls } from "@/components/store/cart/cart-line-controls";
import { CartStockAdjust, CartSyncProvider, CheckoutLabel, ForgetCartNotices, WhileSaving } from "@/components/store/cart/cart-sync";
import { StickyTotalBar } from "@/components/store/cart/sticky-total-bar";
import { isPack, itemsLabel, physicalText, stockAdjustment, unitPriceText } from "@/components/store/cart/cart-model";
import { MAINTENANCE_PATH } from "@config/maintenance";
import { leftOutTexts } from "@/components/store/shared-cart/left-out-model";
import { SafeImg } from "@/components/store/safe-img";
import { BulkBuyNotice } from "@/components/store/bulk-buy-notice";
import { storeContact } from "@/modules/settings/store-contact";
import { currentPartner } from "@/modules/partners/partner.session";
import { eachText, partnerLines, type PartnerPrice } from "@/modules/partners/partner-price";
import { PartnerPriceTag } from "@/components/store/partner/partner-price-tag";
import { CartTotalRows, PartnerNote, SavingsBadge } from "@/components/store/partner/partner-ui";

export const dynamic = "force-dynamic"; // preço e disponibilidade são sempre recalculados
export const metadata = { title: "Carrinho", robots: { index: false } };

const DOT: Record<CartLine["availabilityLabel"], string> = { "Disponível": "bg-[var(--st-g-ui)]", "Poucas unidades": "bg-amber-500", "Indisponível": "bg-amber-600", "Sob encomenda": "bg-st-line-strong", "Sob consulta": "bg-st-line-strong" };

/**
 * Carrinho (24B.1). Tudo vem de `getCart` (recalculado no servidor a cada leitura): preço, subtotal, cupom,
 * disponibilidade e problemas por item. Nenhum valor é calculado aqui além de texto de apresentação.
 */
export default async function CartPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const leftOut = leftOutTexts(await searchParams);   // R-232: o que o link não conseguiu pôr no carrinho
  const token = await readCartToken();
  // R-146: o cupom é conferido para o cliente NA SESSÃO (o mesmo que o pedido vai usar)
  // Arq 51: o parceiro do link (cookie conferido) — o desconto dele sai do MESMO motor de cupom
  const cart = token ? await getCart(token, (await currentCustomer())?.id ?? null, await currentPartner()) : null;
  const pickupOn = await pickupExpressPublic().catch(() => false);
  if (!cart || cart.lines.length === 0) return <EmptyCart />;
  const { whatsappUrl } = await storeContact();   // só o número da loja (configuração do painel) para o aviso de compra em quantidade

  const savingsCents = cart.coupon?.partner ? cart.discountCents : 0;
  const blocked = cart.problems.length > 0;
  const belowMin = cart.belowMinOrder;   // a MESMA conta do pedido (`order-minimum.ts`: o desconto do parceiro não conta)
  // Arq 49 (§17): o desconto que o motor JÁ deu, repartido pelas linhas — a soma delas é sempre o total dos produtos
  const deals = partnerLines(cart.lines.map((l) => l.lineTotalCents), { partnerDiscount: !!cart.coupon?.partner && !!cart.partner?.positions.carrinho, discountCents: cart.discountCents });
  // o estoque caiu com itens já no carrinho: um ajuste só, para todas as linhas
  const stockFixes = cart.lines.flatMap((l) => { const target = stockAdjustment(l);
    return target == null ? [] : [{ offerId: l.offerId, productName: l.productName, quantity: l.quantity, target, packQty: l.packQty, baseUnit: l.baseUnit }]; });
  return (<CartSyncProvider server={Object.fromEntries(cart.lines.map((l) => [l.offerId, l.quantity]))}><div className="pb-24 lg:pb-0">
    <TrackEvent type="cart_view" />
    <CartStockAdjust fixes={stockFixes} />
    <header className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Carrinho</h1>
      <p className="text-sm text-st-muted">{itemsLabel(cart.lines.length)}</p>
    </header>

    {leftOut.length > 0 && <div role="status" className="mb-4 grid gap-1 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      {leftOut.map((t) => <p key={t}>{t}</p>)}
    </div>}

    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
      <section aria-label="Itens do carrinho" className="min-w-0">
        <ul className="grid gap-3">{cart.lines.map((l, i) => <CartItem key={l.offerId} line={l} deal={deals[i]} />)}</ul>
        <Link href="/c" className="mt-5 inline-flex min-h-10 items-center text-sm text-st-muted hover:text-st-ink"><span className="st-link py-0.5">Continuar comprando</span></Link>
        {/* compra em quantidade (06/12/2026): na coluna dos itens, FORA do resumo fixo — não fica entre o cliente e o botão do checkout */}
        <BulkBuyNotice variant="card" whatsappUrl={whatsappUrl} quoteHref="/orcamento" className="mt-5" />
        {pickupOn && <PickupCartCheck />}
      </section>

      <aside aria-labelledby="resumo-t" className="lg:self-start">
        <div id="resumo-carrinho" className="rounded-2xl border border-st-line bg-st-surface p-5 lg:sticky lg:top-28">
          <h2 id="resumo-t" className="text-lg font-semibold">Resumo</h2>
          <WhileSaving><CartTotalRows items={itemsLabel(cart.lines.length)} subtotalCents={cart.subtotalCents} discountCents={cart.discountCents} totalCents={cart.totalCents} coupon={cart.coupon} /></WhileSaving>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-st-muted"><Truck className="h-3.5 w-3.5" aria-hidden />Frete e prazo aparecem no checkout, pelo CEP de entrega.</p>
          {cart.partner?.positions.carrinho && <>
            {/* B1 da r293: a economia também é conta do servidor — espera junto com o total */}
            {savingsCents > 0
              ? <WhileSaving align="start" className="mt-3"><div className="grid gap-3"><div><SavingsBadge cents={savingsCents} /></div><PartnerNote partner={cart.partner} where="carrinho" savingsCents={savingsCents} /></div></WhileSaving>
              : <PartnerNote partner={cart.partner} where="carrinho" savingsCents={0} className="mt-3" />}
          </>}

          <div aria-live="polite">
            {blocked && <p role="status" className="mt-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">Ajuste os itens destacados para continuar.</p>}
            {!blocked && belowMin && <p className="mt-4 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">O pedido mínimo é de {formatBRL(cart.minOrderCents)}{cart.discountCents > 0 ? ` (${minimumBasis({ subtotalCents: cart.subtotalCents, discountCents: cart.discountCents, partnerDiscount: !!cart.coupon?.partner })})` : ""}.</p>}
          </div>
          {cart.checkoutReady
            ? <Link href="/checkout" className="st-btn st-btn-primary mt-4 min-h-12 w-full text-base"><CheckoutLabel>Continuar para o checkout<ArrowRight className="st-shift h-4 w-4" aria-hidden /></CheckoutLabel></Link>
            : <button type="button" disabled className="st-btn st-btn-primary mt-4 min-h-12 w-full cursor-not-allowed text-base opacity-50">Continuar para o checkout</button>}
          <div className="mt-4 border-t border-st-line pt-3"><CouponBox applied={cart.coupon?.code ?? null} problem={cart.couponProblem} /></div>
        </div>
      </aside>
    </div>
    {cart.checkoutReady && <StickyTotalBar targetId="resumo-carrinho" label={`Subtotal · ${itemsLabel(cart.lines.length)} · frete no checkout`} valueText={<WhileSaving inline align="start">{formatBRL(cart.totalCents)}</WhileSaving>} href="/checkout" cta={<CheckoutLabel>Checkout<ArrowRight className="h-4 w-4" aria-hidden /></CheckoutLabel>} />}
  </div></CartSyncProvider>);
}

function CartItem({ line: l, deal }: { line: CartLine; deal: PartnerPrice | null }) {
  const pack = isPack(l);
  const shownTotal = l.unitPriceCents != null ? l.unitPriceCents * l.quantity : null;
  const suggestion = l.problems.find((p) => p.suggestedQuantity != null)?.suggestedQuantity ?? null;
  return (<li className={`rounded-2xl border bg-st-surface p-4 sm:p-5 ${l.problems.length ? "border-amber-400 dark:border-amber-600" : "border-st-line"}`}>
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 sm:grid-cols-[6rem_minmax(0,1fr)_auto]">
      <Link href={`/p/${l.productSlug}`} tabIndex={-1} aria-hidden className="block aspect-square overflow-hidden rounded-xl bg-st-soft">
        {l.imageUrl
          ? <SafeImg src={l.imageUrl} alt="" width={96} height={96} loading="lazy" className="h-full w-full object-contain"
            fallback={<span className="flex h-full w-full items-center justify-center text-st-muted"><ImageOff className="h-6 w-6" /></span>} />
          : <span className="flex h-full w-full items-center justify-center text-st-muted"><ImageOff className="h-6 w-6" /></span>}
      </Link>

      <div className="min-w-0">
        <Link href={`/p/${l.productSlug}`} className="ui-link leading-snug">{l.productName}</Link>
        <dl className="mt-1 grid gap-0.5 text-sm">
          <div className="flex flex-wrap gap-x-1.5"><dt className="text-st-muted">{pack ? "Pack:" : "Venda:"}</dt><dd>{pack ? l.offerLabel : `por ${l.baseUnit.one}`}</dd></div>
          <div className="flex items-center gap-1.5"><dt className="sr-only">Disponibilidade:</dt><span aria-hidden className={`h-2 w-2 rounded-full ${DOT[l.availabilityLabel]}`} /><dd>{l.availabilityLabel}</dd></div>
        </dl>
      </div>

      {/* preço: abaixo no celular (linha inteira), à direita no desktop */}
      <div className="col-span-2 flex items-baseline justify-between gap-3 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:block sm:text-right">
        <span className="text-sm text-st-muted sm:hidden">Subtotal</span>
        <WhileSaving id={l.offerId}>
          {deal ? <>
            <p><PartnerPriceTag price={deal} size="line" className="text-lg" /></p>
            {l.quantity > 1 && <p className="text-xs text-st-muted tabular-nums">{eachText(deal.finalCents, l.quantity, pack ? "pacote" : l.baseUnit.one)}</p>}
          </> : shownTotal != null ? <>
            <p className={`text-lg font-semibold tabular-nums ${l.purchasable ? "" : "text-st-muted"}`}>{formatBRL(shownTotal)}</p>
            {l.onSale && l.regularUnitPriceCents && <p className="text-xs text-st-muted line-through tabular-nums">{formatBRL(l.regularUnitPriceCents * l.quantity)}</p>}
            {l.quantity > 1 && <p className="text-xs text-st-muted tabular-nums">{unitPriceText(l)}</p>}
          </> : <p className="text-sm font-medium text-st-muted">Sob consulta</p>}
        </WhileSaving>
      </div>

      <div className="col-span-2 sm:col-span-2 sm:col-start-2">
        <CartLineControls offerId={l.offerId} productName={l.productName} quantity={l.quantity} minQty={l.minQty} qtyStep={l.qtyStep} packQty={l.packQty} baseUnit={l.baseUnit} suggestedQuantity={suggestion} maxQuantity={l.maxQuantity} plentyInStock={l.plentyInStock} />
        {pack && <WhileSaving id={l.offerId} align="start" className="mt-2"><p className="text-sm"><span className="text-st-muted">Total físico: </span><span className="font-semibold tabular-nums">{physicalText(l)}</span></p></WhileSaving>}
        {l.problems.length > 0 && <ul className="mt-2 grid gap-1">{l.problems.map((p) => (<li key={p.code} className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{p.message}{!l.purchasable && shownTotal != null ? " Este item fica fora do total até ser ajustado." : ""}</li>))}</ul>}
      </div>
    </div>
  </li>);
}

function EmptyCart() {
  return (<div className="mx-auto max-w-lg py-12 text-center sm:py-16">
    <ForgetCartNotices />
    <span aria-hidden className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-st-soft"><ShoppingBag className="h-6 w-6" /></span>
    <h1 className="mt-5 text-2xl font-semibold tracking-tight">Seu carrinho está vazio.</h1>
    <p className="mt-2 text-st-muted">Encontre pixels, módulos, receptoras e outros componentes para o seu painel.</p>
    <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:justify-center">
      <Link href="/c" className="st-btn st-btn-primary min-h-12">Ver produtos<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
    </div>
    <form action="/buscar" role="search" aria-label="Buscar componentes" className="mx-auto mt-4 flex max-w-sm gap-2">
      <label htmlFor="busca-vazio" className="sr-only">Buscar componentes</label>
      <input id="busca-vazio" name="q" maxLength={80} placeholder="Buscar componentes (ex.: P3.9)" className="h-12 min-w-0 flex-1 rounded-full border border-st-line bg-st-surface px-4 text-sm outline-none focus:border-st-ink" />
      <button className="st-btn st-btn-secondary min-h-12 shrink-0 px-4"><Search className="h-4 w-4" aria-hidden /><span className="sr-only sm:not-sr-only">Buscar</span></button>
    </form>
    <p className="mt-8 text-sm text-st-muted"><Link href={MAINTENANCE_PATH} className="inline-flex min-h-10 items-center hover:text-st-ink"><span className="st-link py-0.5">Precisa de ajuda para identificar uma peça?</span></Link></p>
  </div>);
}
