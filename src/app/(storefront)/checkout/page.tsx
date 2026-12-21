import { minimumBasis } from "@/modules/cart/order-minimum";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Info, ShoppingBag } from "lucide-react";
import { readCartToken } from "@/modules/cart/cart.session";
import { getCheckoutSummary } from "@/modules/checkout/checkout.service";
import { storeContact } from "@/modules/catalog/catalog.service";
import { directChargeReady } from "@/modules/payments/payments.service";
import { checkoutProOffered } from "@/modules/payments/checkout-sessions.service";
import { checkoutProConfig } from "@config/checkout-pro";
import { checkoutConfig } from "@config/checkout";
import { TrackEvent } from "@/components/store/track-event";
import { CheckoutFlow } from "@/components/store/checkout/checkout-flow";
import { ScrollToTop } from "@/components/store/checkout/scroll-to-top";
import { currentCustomer } from "@/lib/customer-session";
import { currentPartner } from "@/modules/partners/partner.session";
import { listCustomerAddresses } from "@/modules/customers/customer-account.service";
import { BUY_NOW_OTHERS_NOTICE, buyNowQuantityNotice, showBuyNowOthersNotice } from "@/modules/cart/buy-now";

export const dynamic = "force-dynamic";
export const metadata = { title: "Finalizar pedido", robots: { index: false } };

/**
 * Checkout em etapas (24B.1): Identificação → Entrega → Pagamento → Revisão. A página só entrega o ponto de
 * partida calculado no servidor; cada etapa que envolve dinheiro pergunta de novo ao servidor
 * (`checkoutShippingAction`, `checkoutReviewAction`) e `placeOrder` recalcula tudo na finalização.
 */
export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ cep?: string; via?: string | string[]; item?: string | string[]; antes?: string | string[] }> }) {
  const token = await readCartToken();
  const { cep, via, item, antes } = await searchParams;
  // R-146: o desconto mostrado é o do cliente NA SESSÃO (o mesmo que o pedido vai aplicar)
  const summary = token ? await getCheckoutSummary(token, (await currentCustomer())?.id ?? null, null, await currentPartner()) : null;
  if (!summary || summary.empty) return (<div className="mx-auto max-w-lg py-12 text-center sm:py-16">
    <span aria-hidden className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-st-soft"><ShoppingBag className="h-6 w-6" /></span>
    <h1 className="mt-5 text-2xl font-semibold tracking-tight">Seu carrinho está vazio.</h1>
    <p className="mt-2 text-st-muted">Adicione produtos para finalizar uma compra.</p>
    <Link href="/c" className="st-btn st-btn-primary mt-6 min-h-12">Ver produtos<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link></div>);
  if (!summary.ready) return (<div className="mx-auto max-w-xl py-10">
    <h1 className="text-2xl font-semibold tracking-tight">Revise seu carrinho</h1>
    <p className="mt-2 text-st-muted">Alguns itens mudaram desde que foram adicionados. Ajuste no carrinho para continuar.</p>
    <ul className="mt-4 grid gap-2">{summary.issues.map((i) => <li key={i} className="flex gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{i}</li>)}
      {summary.issues.length === 0 && summary.belowMinOrder && <li className="rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">O pedido ainda não atingiu o valor mínimo{summary.discountCents > 0 ? ` (${minimumBasis({ subtotalCents: summary.subtotalCents, discountCents: summary.discountCents, partnerDiscount: !!summary.coupon?.partner })})` : ""}.</li>}</ul>
    <Link href="/carrinho" className="st-btn st-btn-primary mt-6 min-h-12"><ArrowLeft className="h-4 w-4" aria-hidden />Voltar ao carrinho</Link></div>);

  const [contact, me] = await Promise.all([storeContact(), currentCustomer()]);
  const qtyNotice = buyNowQuantityNotice({ via, item, antes }, summary.lines);
  const gatewayReady = directChargeReady();                     // cobrança direta: só se ligada E configurada
  // A-2: com o Checkout Pro oferecido a etapa de pagamento reflete o fluxo real (pagamento no Mercado Pago após finalizar)
  const checkoutPro = checkoutProOffered() ? { maxInstallments: checkoutProConfig.maxInstallments } : null;
  // conta logada (24B.2): só dados PERMITIDOS da própria conta, para preencher — tudo continua editável e revalidado no servidor
  const account = me ? { name: me.name, email: me.email, phone: me.phone ?? "",
    addresses: (await listCustomerAddresses(me.id)).map((a) => ({ id: a.id, zip: a.zip, street: a.street, number: a.number, complement: a.complement ?? "", district: a.district, city: a.city, state: a.state, recipient: a.recipient })) } : null;
  return (<div>
    <ScrollToTop />
    <TrackEvent type="checkout_started" onceKey="checkout_started" />
    <nav aria-label="Você está em" className="mb-3 text-sm text-st-muted"><Link href="/carrinho" className="inline-flex min-h-10 items-center gap-1 hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden /><span className="st-link py-0.5">Voltar ao carrinho</span></Link></nav>
    <h1 className="mb-6 text-2xl font-semibold tracking-tight sm:text-3xl">Finalizar pedido</h1>
    {/* R-210: veio do "Comprar agora" e o carrinho tinha outros itens — eles entram neste pedido; o cliente decide antes de pagar */}
    {showBuyNowOthersNotice(via, summary.lines.length) && <p role="status" data-testid="aviso-comprar-agora" className="mb-5 flex gap-2.5 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>{BUY_NOW_OTHERS_NOTICE}</span></p>}
    {/* M-1 (r218): a mesma opção já estava no carrinho com outra quantidade — a de agora vem do carrinho, a anterior só para o texto */}
    {qtyNotice && <p role="status" data-testid="aviso-quantidade-trocada" className="mb-5 flex gap-2.5 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>{qtyNotice}</span></p>}
    <CheckoutFlow
      initial={{ lines: summary.lines, subtotalCents: summary.subtotalCents, discountCents: summary.discountCents, coupon: summary.coupon, couponProblem: summary.couponProblem, partner: summary.partner }}
      initialZip={cep && /^\d{5}-?\d{3}$/.test(cep) ? cep : ""}
      gatewayReady={gatewayReady} checkoutPro={checkoutPro} whatsappUrl={contact.whatsappUrl} reservationMinutes={checkoutConfig.reservationTtlMinutes} account={account} />
  </div>);
}
