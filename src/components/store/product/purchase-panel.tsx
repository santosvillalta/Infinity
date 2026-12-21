"use client";
import { useActionState, useContext, useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Check, ChevronDown, Clock, Info, Loader2, MessageCircle, Minus, PackageSearch, Plus, ShoppingBag, Truck, Zap } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { formatBRL } from "@/lib/money";
import { eachText, partnerPrice } from "@/modules/partners/partner-price";
import { TemplateText } from "@/components/store/partner/partner-bits";
import { PartnerPriceTag, PartnershipSeal } from "@/components/store/partner/partner-price-tag";
import { SavingsBadge, type ProductPartner } from "@/components/store/partner/partner-ui";
import type { PublicOffer } from "@/modules/catalog/catalog.service";
import { priceForAction, shippingForAction, type ShippingEstimate } from "@/app/(storefront)/p/[slug]/actions";
import { addToCartAction, buyNowAction } from "@/app/(storefront)/carrinho/actions";
import { publicOfferAvailabilityLabels } from "@config/labels";
import { revealElement } from "../reveal";
import { BulkBuyNotice } from "@/components/store/bulk-buy-notice";
import { CompactSlotContext } from "./sticky-box-context";
import { CompactBuyBar } from "./compact-buy-bar";
import { stockLabel, etaLabel, formatZipInput, perUnitLabel, physicalUnits, quantityNoun, savingsPercent, shippingPriceLabel, snapQuantity, stepQuantity } from "./purchase-model";

type ServerPrice = { unitPriceCents: number; lineTotalCents: number; regularPriceCents: number; onSale: boolean };
type Props = {
  /** Retirada expressa: opções com selo e o texto (o servidor decide; sem chave ligada, vazio). */
  pickupBadge?: { offerIds: string[]; label: string | null };
  offers: PublicOffer[]; baseUnit: { one: string; many: string }; purchasable: boolean; availabilityLabel: string;
  leadTimeDays: number | null; whatsappUrl: string | null; productName: string;
  /** página de exemplo (dev): nada é enviado ao servidor; compra e frete desativados com aviso. */
  demo?: boolean;
  /** "Tire sua dúvida sobre este produto" (PR 1): conversa particular do Atendimento ligada ao produto; logo abaixo da compra */
  askHref?: string;
  /** R-190: "a loja paga até X do frete a partir de Y" — regra da loja lida no servidor (null = sem frete subsidiado) */
  freeShipping?: { capCents: number; freeAboveCents: number } | null;
  /** espaço reservado na caixa de compra, logo abaixo do frete: selo "Retirada expressa em SP" do plano #205 (hoje vazio) */
  shippingBadge?: React.ReactNode;
  /** parceiro do link (cookie válido, parceiro ativo, sem cupom no lugar): preço cortado + valor da parceria + selo (Arq 49, §17); null = preço cheio */
  partner?: ProductPartner | null;
};

/** "Tire sua dúvida sobre este produto" (PR 1): conversa particular do Atendimento ligada ao produto — com e sem compra possível. */
function AskAboutProduct({ href }: { href: string }) {
  return (<div className="grid gap-1">
    <Link href={href} className="st-btn st-btn-brand min-h-11 w-full whitespace-normal py-2 text-center text-[0.95rem]"><MessageCircle className="st-brand-icon h-5 w-5" aria-hidden />Tire sua dúvida sobre este produto</Link>
    <p className="text-center text-xs text-st-muted">Conversa particular com a equipe Infinity. A resposta chega na sua conta e por <span className="whitespace-nowrap">e-mail</span>.</p>
  </div>);
}

const initialPrice = (o: PublicOffer | undefined): ServerPrice | null =>
  o?.price ? { unitPriceCents: o.price.unitPriceCents, lineTotalCents: o.price.unitPriceCents * o.minQty, regularPriceCents: o.price.regularPriceCents, onSale: o.price.onSale } : null;

/**
 * Compra: preço (destaque) → packs → disponibilidade/prazo → quantidade + botão → ações secundárias → frete.
 * O preço NUNCA é calculado aqui: toda troca de pack/quantidade pergunta ao servidor, e carrinho/checkout
 * revalidam tudo (oferta ativa, produto publicado, mínimo, passo, estoque). A UI só ajuda a montar um pedido válido.
 */
/** Com o preço da parceria a barra do celular pode passar da altura de sempre (tela estreita): ela informa a própria altura, e o WhatsApp e o aviso
 *  de estatística sobem com ela (globals.css). Sem o link não é usada, e vale o 5.75rem de sempre. */
function reportBarHeight(el: HTMLDivElement | null) {
  if (!el || typeof ResizeObserver === "undefined") return;
  const root = document.documentElement;
  const tell = () => { const safeArea = Math.max(0, parseFloat(getComputedStyle(el).paddingBottom) - 12); if (el.offsetHeight) root.style.setProperty("--st-buybar-h", `max(5.75rem, ${Math.ceil(el.offsetHeight - safeArea + 10)}px)`); };
  const ro = new ResizeObserver(tell); ro.observe(el); tell();
  return () => { ro.disconnect(); root.style.removeProperty("--st-buybar-h"); };
}

export function PurchasePanel({ offers, baseUnit, purchasable, availabilityLabel, leadTimeDays, whatsappUrl, productName, demo = false, askHref, freeShipping, shippingBadge, pickupBadge, partner = null }: Props) {
  const start0 = offers.find((o) => o.isDefault && o.price) ?? offers.find((o) => o.price) ?? offers.find((o) => o.isDefault) ?? offers[0];
  const [offerId, setOfferId] = useState(start0?.id ?? "");
  const offer = offers.find((o) => o.id === offerId);
  const [qty, setQty] = useState(start0?.minQty ?? 1);
  const [qtyText, setQtyText] = useState(String(start0?.minQty ?? 1));
  const [price, setPrice] = useState<ServerPrice | null>(initialPrice(start0));
  const [priceError, setPriceError] = useState<string | null>(null);
  /** aviso quando o cliente tentou uma quantidade acima do estoque e a tela voltou ao máximo (nunca depende de hover) */
  const [capNote, setCapNote] = useState<string | null>(null);
  const [pricing, startPricing] = useTransition();
  const [cart, addAction, adding] = useActionState(addToCartAction, {});
  // "Comprar agora" (R-210): mesmo formulário (pack + quantidade); sucesso = o servidor leva ao checkout, erro = mensagem aqui
  const [buy, buyAction, buying] = useActionState(buyNowAction, {});
  const [lastAction, setLastAction] = useState<"add" | "buy">("add");
  const busy = adding || buying;
  // B-4 (r218): durante um novo envio o erro anterior some (a resposta nova decide o que mostrar)
  const shownError = busy ? undefined : lastAction === "buy" ? buy.error : cart.error;
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  // prévia UI/UX: posição do bloco de compra em relação à tela — "below" (ainda não chegou), "visible", "above" (já passou)
  const [ctaPos, setCtaPos] = useState<"below" | "visible" | "above">("visible");
  const ids = { group: useId(), qty: useId(), qtyHelp: useId(), cartMsg: useId() };
  // opção B (Arq 46): caixa inteira sem espaço na tela → a versão compacta é desenhada neste slot (portal) quando a inteira já saiu da tela
  const { slot: compactSlot, shown: compactShown, reportHeight } = useContext(CompactSlotContext);

  const refresh = (id: string, q: number) => {
    if (demo) return;
    startPricing(async () => {
      const r = await priceForAction(id, q);
      if (r.ok) { setPrice(r); setPriceError(null); } else { setPrice(null); setPriceError(r.reason); }
    });
  };
  const capMessage = (o: PublicOffer) => `Só temos ${(o.maxQuantity ?? 0).toLocaleString("pt-BR")} ${quantityNoun(o.maxQuantity ?? 0, o.packQty, baseUnit)} em estoque; ajustamos a quantidade.`;
  const chooseOffer = (o: PublicOffer) => { setCapNote(null); setOfferId(o.id); setQty(o.minQty); setQtyText(String(o.minQty)); setPrice(initialPrice(o)); setPriceError(null); if (o.price) refresh(o.id, o.minQty); };
  const commitQty = (q: number) => {
    if (!offer) return;
    const valid = snapQuantity(q, offer.minQty, offer.qtyStep, offer.maxQuantity);
    setCapNote(offer.purchasable && offer.maxQuantity != null && q > offer.maxQuantity ? capMessage(offer) : null);
    setQty(valid); setQtyText(String(valid));
    if (offer.price) refresh(offer.id, valid);
  };
  const onType = (text: string) => {
    setQtyText(text.replace(/\D/g, "").slice(0, 6));
    if (debounce.current) clearTimeout(debounce.current);
    const n = Number(text);
    if (offer && offer.purchasable && offer.maxQuantity != null && n > offer.maxQuantity) { setCapNote(capMessage(offer)); return; }   // acima do estoque: avisa já; ao sair do campo volta ao máximo
    if (offer && Number.isInteger(n) && n >= offer.minQty && (n - offer.minQty) % offer.qtyStep === 0) {
      setQty(n);
      debounce.current = setTimeout(() => { if (offer.price) refresh(offer.id, n); }, 350);
    }
  };

  // barra fixa no celular sempre que o bloco de compra está fora da tela e a compra é possível:
  // abaixo = preço + "ver opções" (rola até o bloco; o cliente escolhe o pack antes); acima = "Adicionar" (como antes)
  useEffect(() => {
    const el = ctaRef.current; if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setCtaPos(e.isIntersecting ? "visible" : e.boundingClientRect.top > 0 ? "below" : "above"), { threshold: 0 });
    io.observe(el); return () => io.disconnect();
  }, []);
  /** "Alterar" na compacta: volta à caixa inteira, no pack escolhido (ou na quantidade), e dá o foco ali */
  const goToChoice = () => revealElement(document.querySelector<HTMLElement>('[data-testid="caixa-compra"] input[name="oferta"]:checked') ?? document.getElementById(ids.qty), { block: "center" });
  const goToBuy = () => { ctaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); };

  if (!offer) return (<div className="grid gap-7"><div className="rounded-2xl border border-st-line bg-st-surface p-5">
    <p className="font-semibold">Sem opções de compra no momento</p>
    <p className="mt-1 text-sm text-st-muted">Peça um orçamento e retornamos com a disponibilidade e os valores.</p>
    <Link href="/orcamento" className="st-btn st-btn-primary mt-4 w-full">Solicitar orçamento</Link></div>
    {askHref && <AskAboutProduct href={askHref} />}</div>);

  // comprável = o SERVIDOR derivou este pack como comprável (preço + estoque para a menor compra válida); o carrinho revalida
  const canBuy = !demo && purchasable && offer.purchasable && !!offer.price && !!price && !priceError;
  const unavailableNow = !demo && offer.availability === "out_of_stock";
  const isPack = offer.packQty > 1;
  const availNow = !demo && offer.purchasable ? stockLabel({ maxQuantity: offer.maxQuantity, plenty: offer.plentyInStock }, offer.packQty, baseUnit) : null;   // "3 unidades disponíveis" (pouco) ou "Em estoque" (muito: o número real não vem ao navegador)
  const atMax = offer.maxQuantity != null && qty >= offer.maxQuantity;
  const offerStatus = publicOfferAvailabilityLabels[offer.availability] ?? availabilityLabel;
  const shown = price ? (qty > 1 ? price.lineTotalCents : price.unitPriceCents) : null;
  const save = price?.onSale ? savingsPercent(price.unitPriceCents, price.regularPriceCents) : null;
  // Arq 49: o preço da parceria sai da função única, sobre o TOTAL da quantidade; "por pacote" e "por unidade" saem desse total
  const deal = partner && !demo ? partnerPrice(shown, partner.percent) : null;
  // r252 P-2: a quantidade muda na hora e o preço só depois da resposta; divide-se pela quantidade DO PREÇO mostrado, nunca pela recém-digitada
  const pricedQty = price && shown != null && price.unitPriceCents > 0 ? Math.max(1, Math.round(shown / price.unitPriceCents)) : qty;
  const unitRef = price ? perUnitLabel(deal ? deal.finalCents / pricedQty : price.unitPriceCents, offer.packQty, baseUnit) : null;
  const partnerText = partner && deal ? (partner.text
    ? <TemplateText template={partner.text} values={{ parceiro: partner.name, desconto: `${partner.percent}%`, preco: formatBRL(deal.finalCents), economia: formatBRL(deal.discountCents) }} />
    : <>Preço com a parceria {partner.name} ({partner.percent}%)</>) : null;
  /** nas barras fixas: o selo pequeno e o texto curto; na do celular, estreita, só o nome ao lado da logo (sem logo, o selo já é o nome); o leitor de tela ouve a frase inteira */
  const barNote = (narrow: boolean) => partner && deal ? <span className="flex min-w-0 items-center gap-1.5 text-xs text-green-800 dark:text-green-300">{partner.seal && <PartnershipSeal name={partner.name} logo={partner.logo ?? null} symbol decorative className="shrink-0" />}{narrow && partner.seal ? <><span className="sr-only">com a parceria {partner.name}</span>{partner.logo && <b className="truncate font-semibold" aria-hidden>{partner.name}</b>}</> : <span className="truncate">com a parceria {partner.name}</span>}</span> : null;
  const quoteHref = demo ? "/orcamento" : `/orcamento?produto=${offer.id}`;
  const waHref = whatsappUrl ? `${whatsappUrl}?text=${encodeURIComponent(`Olá! Tenho interesse em ${productName} (${offer.label}).`)}` : null;
  const priceCaption = isPack ? (qty > 1 ? `Total de ${qty} pacotes de ${offer.label}` : `Preço do pacote de ${offer.label}`) : qty > 1 ? `Total de ${qty} ${baseUnit.many}` : "Preço";

  // caixa de compra compacta (Arq 23, PR B): espaços menores para caber na tela e ficar fixa ao rolar
  return (<div className="@container grid gap-4">
    {/* ===== 1. Preço em destaque ===== */}
    <div aria-live="polite">
      <p className="text-sm text-st-muted">{demo || !offer.price ? "Preço" : priceCaption}</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {demo ? <span className="text-[2.1rem] font-semibold leading-none tracking-tight text-st-muted sm:text-[2.4rem]">Preço a definir</span>
          : deal ? <PartnerPriceTag price={deal} size="hero" />
          : shown != null ? <span className="text-[2.4rem] font-semibold leading-none tracking-tight tabular-nums sm:text-[2.6rem]">{formatBRL(shown)}</span>
          : <span className="text-[2.1rem] font-semibold leading-none tracking-tight sm:text-[2.5rem]">Sob consulta</span>}
        {/* com a parceria, o riscado é o preço sem ela; o "de" da promoção some (nunca dois riscados) */}
        {price?.onSale && !deal && <span className="text-base text-st-muted line-through tabular-nums">{formatBRL(qty > 1 ? price.regularPriceCents * qty : price.regularPriceCents)}</span>}
        {save != null && <span className="rounded-full bg-[color-mix(in_srgb,var(--st-g-ui)_18%,transparent)] px-2.5 py-0.5 text-sm font-semibold">{deal ? "Promoção " : ""}−{save}%</span>}
        {pricing && <Loader2 className="h-5 w-5 animate-spin text-st-muted" aria-label="Atualizando preço" />}
      </div>
      <p className="mt-2 text-sm text-st-muted">
        {[price && qty > 1 && isPack ? (deal ? eachText(deal.finalCents, pricedQty, "pacote") : `${formatBRL(price.unitPriceCents)} por pacote`) : null, unitRef, physicalUnits(qty, offer.packQty, baseUnit)].filter(Boolean).join(" · ")}
      </p>
      {/* selo A + texto do painel + economia (Arq 49): a mesma conta do carrinho; o desconto de verdade é do servidor */}
      {partner && deal && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm" data-testid="preco-parceiro">
        {partner.seal && <PartnershipSeal name={partner.name} logo={partner.logo ?? null} />}
        <span className="min-w-0 tabular-nums">{partnerText}</span>
        <SavingsBadge cents={deal.discountCents} /></div>}
      {priceError && <p role="alert" className="mt-2 text-sm text-amber-700 dark:text-amber-300">{priceError}</p>}
    </div>

    {/* ===== 2. Packs (ofertas do MESMO produto) ===== */}
    {offers.length > 1 && <fieldset>
      <legend id={ids.group} className="mb-3 text-sm font-semibold">Escolha o pack</legend>
      {/* celular: lista (uma linha por pack, preço à direita); coluna com 28rem ou mais (@md, largura do bloco e não da tela): cartões em 3 colunas */}
      <div role="radiogroup" aria-labelledby={ids.group} className="grid grid-cols-1 gap-2 @md:grid-cols-3 @md:gap-2.5">
        {offers.map((o) => { const on = o.id === offerId; const od = partner && !demo ? partnerPrice(o.price?.unitPriceCents, partner.percent) : null;
          const per = o.price ? perUnitLabel(od?.finalCents ?? o.price.unitPriceCents, o.packQty, baseUnit) : null;
          const out = o.availability === "out_of_stock";
          return (<label key={o.id} className={`relative flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl @md:min-h-[5.25rem] @md:flex-col @md:items-stretch @md:justify-center @md:gap-0 border px-4 py-3 @md:px-3.5 transition-[border-color,background-color,box-shadow,transform] duration-200 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-st-ink ${on ? "border-st-ink bg-st-surface shadow-[inset_0_0_0_1px_var(--st-ink)]" : out ? "border-dashed border-st-line bg-st-bg hover:border-st-line-strong" : "border-st-line bg-st-surface hover:-translate-y-px hover:border-st-line-strong"}`}>
            {/* rádio nativo invisível cobrindo o cartão: clique/toque em qualquer ponto, teclado (setas) e leitor de tela */}
            <input type="radio" name="oferta" value={o.id} checked={on} onChange={() => chooseOffer(o)} className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-2xl opacity-0" />
            {/* celular estreito: o rótulo pode quebrar ("10.000 / unidades") em vez de encostar no círculo de seleção */}
            <span className="min-w-0 text-[0.95rem] font-semibold leading-tight @md:pr-6">{o.label}</span>
            <span className="ml-auto flex flex-col items-end pr-7 text-right @md:ml-0 @md:items-start @md:pr-0 @md:text-left">
            <span className="mt-1 text-sm tabular-nums text-st-muted">{demo ? "Preço a definir" : od ? <PartnerPriceTag price={od} size="option" /> : o.price ? formatBRL(o.price.unitPriceCents) : "Sob consulta"}</span>
            {out ? <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Indisponível no momento</span> : per && <span className="text-xs text-st-muted">{per}</span>}</span>
            <span aria-hidden className={`absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 @md:top-3 @md:translate-y-0 items-center justify-center rounded-full border transition-colors ${on ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line-strong"}`}>{on && <Check className="h-3 w-3" strokeWidth={3} />}</span>
          </label>); })}
      </div>
    </fieldset>}

    {/* ===== 3. Disponibilidade e prazo ===== */}
    <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {/* estado do PACK selecionado (derivado no servidor), não do produto inteiro */}
      <li className="inline-flex items-center gap-2"><span aria-hidden className={`h-2.5 w-2.5 rounded-full ${offer.availability === "in_stock" ? "bg-[var(--st-g-ui)]" : offer.availability === "out_of_stock" ? "bg-amber-500" : "bg-st-line-strong"}`} />
        <span className="font-medium">{offerStatus}{demo ? " (exemplo)" : ""}</span></li>
      {pickupBadge?.label && canBuy && pickupBadge.offerIds.includes(offer.id) && <li className="inline-flex items-center gap-1.5 rounded-full border border-amber-400 bg-amber-50 px-2.5 py-0.5 text-amber-950 dark:bg-amber-950 dark:text-amber-100" data-testid="selo-retirada"><Zap className="h-3.5 w-3.5" aria-hidden />{pickupBadge.label}</li>}
      {leadTimeDays != null && <li className="inline-flex items-center gap-2 text-st-muted"><Clock className="h-4 w-4" aria-hidden />Envio em até {leadTimeDays} {leadTimeDays === 1 ? "dia útil" : "dias úteis"}</li>}
      {/* R-190: mesma regra que o checkout aplica (servidor); só texto aqui, o valor final do frete sai no checkout */}
      {freeShipping && canBuy && <li className="flex w-full items-start gap-2"><Truck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--st-g-ui)]" aria-hidden />
        <span><span className="font-medium">A loja paga até {formatBRL(freeShipping.capCents)} do frete</span> <span className="text-st-muted">nos pedidos a partir de {formatBRL(freeShipping.freeAboveCents)}</span></span></li>}
    </ul>
    {shippingBadge}

    {/* ===== 4. Quantidade + compra ===== */}
    {/* data-caixa-essencial (botões e mensagem): a caixa fixa (StickyBox, R-212) mantém na tela, abaixo do cabeçalho, tudo do topo até eles */}
    <div ref={ctaRef} className="grid gap-3">
      {/* PR C (R-210): quantidade (uma linha, quando cabe) → "Comprar agora" → "Adicionar ao carrinho" (desenho aprovado em 01/11) */}
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* o seletor conta o que o carrinho conta: pacotes (pack) ou unidades (oferta unitária) */}
          <label htmlFor={ids.qty} className="block text-sm font-semibold">{isPack ? "Quantidade de pacotes" : "Quantidade"}</label>
          <div className="inline-flex items-center rounded-full border border-st-line-strong bg-st-surface">
            <button type="button" aria-label="Diminuir" disabled={qty <= offer.minQty} onClick={() => commitQty(stepQuantity(qty, -1, offer.minQty, offer.qtyStep))}
              className="st-icon-btn h-[3.25rem] w-12 disabled:cursor-not-allowed disabled:opacity-35 @sm:w-10"><Minus className="h-4 w-4" aria-hidden /></button>
            <span className="flex h-[3.25rem] items-center gap-1.5 px-1">
              <input id={ids.qty} inputMode="numeric" pattern="[0-9]*" value={qtyText} aria-describedby={ids.qtyHelp}
                onChange={(e) => onType(e.target.value)} onBlur={() => commitQty(Number(qtyText))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitQty(Number(qtyText)); } }}
                style={{ width: `${Math.max(3, qtyText.length) + 0.5}ch` }}
                className="h-full bg-transparent text-right text-base font-semibold tabular-nums outline-none" />
              <span aria-hidden className="min-w-[4.5rem] text-sm text-st-muted @sm:min-w-[3.75rem]">{quantityNoun(qty, offer.packQty, baseUnit)}</span>
            </span>
            <button type="button" aria-label="Aumentar" disabled={atMax} onClick={() => commitQty(stepQuantity(qty, 1, offer.minQty, offer.qtyStep, offer.maxQuantity))}
              className="st-icon-btn h-[3.25rem] w-12 disabled:cursor-not-allowed disabled:opacity-35 @sm:w-10"><Plus className="h-4 w-4" aria-hidden /></button>
          </div>
        </div>
        <div className="min-w-0" data-caixa-essencial>
          {canBuy ? <form id="form-carrinho" action={addAction} className="grid gap-2">
            <input type="hidden" name="offerId" value={offer.id} /><input type="hidden" name="quantity" value={qty} />
            {/* não desabilita durante o recálculo de preço: o blur do campo dispara o recálculo no meio do clique e o clique
                se perdia (24B.1). Seguro: `addItem`/`setItemForBuyNow` revalidam oferta, quantidade, preço e estoque no servidor.
                Os DOIS ficam desativados enquanto qualquer um envia (R-211); o envio padrão do formulário (barra do celular) é o "Adicionar". */}
            <button formAction={buyAction} onClick={() => setLastAction("buy")} disabled={busy} aria-describedby={ids.cartMsg} data-testid="comprar-agora"
              className="st-btn st-btn-primary min-h-[3.25rem] w-full text-base disabled:opacity-60">
              {buying ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Indo para o checkout…</> : "Comprar agora"}</button>
            <button onClick={() => setLastAction("add")} disabled={busy} aria-describedby={ids.cartMsg} data-testid="adicionar-carrinho" className="st-btn st-btn-secondary min-h-[3.25rem] w-full text-base disabled:opacity-60">
              <ShoppingBag className="h-5 w-5" aria-hidden />{adding ? "Adicionando…" : "Adicionar ao carrinho"}</button>
          </form>
            : demo ? <button type="button" disabled className="st-btn st-btn-primary min-h-[3.25rem] w-full cursor-not-allowed text-base opacity-50">Compra desativada no exemplo</button>
            : unavailableNow ? <button type="button" disabled aria-describedby={ids.qtyHelp} className="st-btn st-btn-primary min-h-[3.25rem] w-full cursor-not-allowed text-base opacity-50">Indisponível no momento</button>
            : <Link href={quoteHref} className="st-btn st-btn-primary min-h-[3.25rem] w-full text-base">Solicitar orçamento</Link>}
        </div>
      </div>
      <div id={ids.qtyHelp}>
        {availNow && <p className="mb-1 text-sm font-medium" data-testid="estoque-disponivel">{availNow}</p>}
        {capNote && <p role="status" className="mb-1 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{capNote}</p>}
        <p className="text-sm"><span className="text-st-muted">Total: </span><span className="font-semibold tabular-nums">{physicalUnits(qty, offer.packQty, baseUnit)}</span>
          {isPack && <span className="text-st-muted"> ({qty} × {offer.label})</span>}</p>
        <p className="mt-0.5 text-xs text-st-muted">{offer.minQty > 1 ? `Mínimo de ${offer.minQty} ${quantityNoun(offer.minQty, offer.packQty, baseUnit)}` : ""}{offer.qtyStep > 1 ? `${offer.minQty > 1 ? ", " : ""}de ${offer.qtyStep} em ${offer.qtyStep}` : ""}</p>
      </div>
      <div id={ids.cartMsg} aria-live="polite" data-caixa-essencial>
        {lastAction === "add" && cart.ok && <p className="flex flex-wrap items-center gap-x-2 rounded-xl bg-[color-mix(in_srgb,var(--st-g-ui)_12%,transparent)] px-3.5 py-2.5 text-sm"><Check className="h-4 w-4" aria-hidden />Adicionado ao carrinho. <Link href="/carrinho" className="ui-link">Ver carrinho</Link></p>}
        {shownError && <p role="alert" className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{shownError}</p>}
      </div>
    </div>

    {/* ===== 5. Compra em quantidade (06/12/2026) + ações secundárias / compra indisponível (estado proposital) ===== */}
    {/* aviso destacado colado na compra, sem hover; só convida a negociar (COMPRA_EM_QUANTIDADE.md). O link antigo "Comprar em quantidade? Peça um orçamento"
        virou o "ou peça um orçamento" do cartão (só quando dá para comprar; nos outros estados o quadro abaixo já tem "Pedir orçamento"). */}
    {!demo && <BulkBuyNotice variant="card" whatsappUrl={whatsappUrl} productName={productName} quoteHref={canBuy ? quoteHref : "/orcamento"} />}
    {canBuy ? (waHref && <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      <a href={waHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-st-muted hover:text-st-ink"><WhatsAppIcon className="h-4 w-4" /><span className="st-link py-0.5">Tirar dúvida no WhatsApp</span></a>
    </div>)
      : <div className="rounded-2xl bg-st-soft p-4">
        <p className="flex items-start gap-2.5 text-sm"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{demo ? "Página de exemplo: a compra online fica ativa quando o produto for publicado com preço."
            : unavailableNow ? `O pacote de ${offer.label} está indisponível no momento. Escolha um pacote menor ou peça um orçamento para esta quantidade.`
            : "A compra online deste item ainda não está disponível. Peça um orçamento e respondemos com disponibilidade e valores."}</span></p>
        {/* revisão do #141: um caminho só por ação. Sem preço, o botão principal acima JÁ é "Solicitar orçamento" (nada a repetir aqui);
            pack esgotado ou exemplo (principal desativado): "Pedir orçamento". Dúvida = botão logo abaixo; WhatsApp = flutuante e quadro de ajuda */}
        {(unavailableNow || demo) && <div className="mt-3 flex flex-wrap gap-2">
          <Link href={quoteHref} className="st-btn st-btn-secondary min-h-11 text-sm"><PackageSearch className="h-4 w-4" aria-hidden />Pedir orçamento</Link>
        </div>}
      </div>}

    {askHref && <AskAboutProduct href={askHref} />}

    <ShippingEstimator offerId={offer.id} quantity={qty} demo={demo} disabled={!offer.price && !demo} />

    {/* ===== Versão compacta (computador/tablet, só quando a caixa inteira não cabe na tela e já saiu dela; StickyBox) ===== */}
    {canBuy && compactSlot && compactShown && createPortal(
      <CompactBuyBar name={productName} priceText={deal ? <PartnerPriceTag price={deal} size="compact" /> : shown != null ? formatBRL(shown) : ""} note={barNote(false)} choiceText={`${qty} ${quantityNoun(qty, offer.packQty, baseUnit)}${isPack ? ` de ${offer.label}` : ""}`}
        buying={buying} adding={adding} busy={busy} buyAction={buyAction} onBuyClick={() => setLastAction("buy")} onAddClick={() => setLastAction("add")} onChange={goToChoice}
        addedOk={lastAction === "add" && !!cart.ok} error={shownError} onHeight={reportHeight} />, compactSlot)}

    {/* ===== Barra fixa (celular): só quando a compra é possível e o botão principal saiu da tela ===== */}
    {canBuy && ctaPos !== "visible" && <div ref={deal ? reportBarHeight : undefined} className="st-buybar fixed inset-x-0 bottom-0 z-40 border-t border-st-line bg-st-surface/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur md:hidden">
      <div className="mx-auto flex max-w-xl items-center gap-3">
        <div className="min-w-0 flex-1"><p className="truncate text-xs text-st-muted">{qty} {quantityNoun(qty, offer.packQty, baseUnit)}{isPack ? ` de ${offer.label}` : ""}</p>
          <p className="text-lg font-semibold leading-tight tabular-nums">{deal ? <PartnerPriceTag price={deal} size="bar" /> : shown != null ? formatBRL(shown) : ""}</p>{barNote(true)}</div>
        {ctaPos === "below"
          ? <button type="button" onClick={goToBuy} className="st-btn st-btn-primary min-h-12 shrink-0 px-5">{offers.length > 1 ? "Escolher e comprar" : "Comprar"}</button>
          : <button type="submit" form="form-carrinho" onClick={() => setLastAction("add")} disabled={busy} className="st-btn st-btn-primary min-h-12 shrink-0 px-5">{adding ? "Adicionando…" : "Adicionar"}</button>}
      </div>
    </div>}
  </div>);
}

/** Estimativa de frete por CEP. Tudo no servidor; "sem opção" nunca vira frete grátis. */
function ShippingEstimator({ offerId, quantity, demo, disabled }: { offerId: string; quantity: number; demo: boolean; disabled: boolean }) {
  const [zip, setZip] = useState("");
  const [result, setResult] = useState<ShippingEstimate | { ok: "demo" } | null>(null);
  const [pending, start] = useTransition();
  const ids = { zip: useId(), err: useId() };
  const [revealTick, setRevealTick] = useState(0);
  const zipRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setResult(null); }, [offerId, quantity]);
  const zipError = result && result.ok === false && result.field === "zip" ? result.message : null;
  const hasShipping = !!result && !zipError;   // r243 B5: vazia (antes do cálculo) a região não entra na árvore de acessibilidade como grupo "Opções de frete"
  // Arq 45 (UX_FRETE_CHECKOUT_CONTA.md): depois do CLIQUE em "Calcular" leva até o resultado (e dá o foco, para o leitor de tela) ou, com o CEP
  // faltando/inválido, até o campo do CEP, com a mensagem logo abaixo. Só o clique conta: limpar o resultado ao mudar a quantidade não rola.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (revealTick > 0) revealElement(zipError ? zipRef.current : resultRef.current); }, [revealTick]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = zip.replace(/\D/g, "");
    if (digits.length !== 8) { setResult({ ok: false, field: "zip", message: "Informe um CEP com 8 dígitos." }); setRevealTick((t) => t + 1); return; }
    if (demo) { setResult({ ok: "demo" }); setRevealTick((t) => t + 1); return; }
    start(async () => { setResult(await shippingForAction(digits, offerId, quantity)); setRevealTick((t) => t + 1); });
  };

  // recolhido (Arq 23, PR B): a caixa de compra fica curta; abre com clique/toque/teclado (details nativo, sem hover).
  // Já abre aberto quando há resultado ou erro, para a resposta nunca ficar escondida.
  return (<details open={result != null || undefined} className="group border-t border-st-line pt-3">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
      <Truck className="h-4 w-4" aria-hidden />Frete e prazo<span className="font-normal text-st-muted">para o seu CEP</span>
      <ChevronDown className="ml-auto h-4 w-4 transition-transform group-open:rotate-180" aria-hidden /></summary>
    {disabled ? <p className="mt-2 text-sm text-st-muted">Esta opção é sob consulta: o frete é combinado junto com o orçamento.</p> : <>
      <form onSubmit={submit} className="mt-3 flex max-w-md gap-2" noValidate>
        <label htmlFor={ids.zip} className="sr-only">CEP de entrega</label>
        <input ref={zipRef} id={ids.zip} inputMode="numeric" autoComplete="postal-code" placeholder="CEP de entrega" value={zip} onChange={(e) => setZip(formatZipInput(e.target.value))}
          aria-invalid={zipError ? true : undefined} aria-describedby={zipError ? ids.err : undefined}
          className={`h-11 min-w-0 flex-1 scroll-mt-32 scroll-mb-28 rounded-full border bg-st-surface px-4 text-sm tabular-nums outline-none transition-colors focus:border-st-ink ${zipError ? "border-amber-600" : "border-st-line"}`} />
        <button disabled={pending} className="st-btn st-btn-secondary min-h-11 shrink-0 px-4 text-sm">{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Calcular</button>
      </form>
      <div ref={resultRef} tabIndex={-1} role={hasShipping ? "group" : undefined} aria-label={hasShipping ? "Opções de frete" : undefined} aria-live="polite" className="mt-3 scroll-mt-32 scroll-mb-28 empty:mt-0">
        {zipError && <p id={ids.err} className="text-sm text-amber-700 dark:text-amber-300">{zipError}</p>}
        {result?.ok === "demo" && <p className="text-sm text-st-muted">Página de exemplo: o frete não é calculado aqui. Em um produto publicado, as opções da transportadora e a retirada aparecem neste espaço.</p>}
        {result && result.ok === false && result.field !== "zip" && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{result.message}</p>}
        {result?.ok === true && result.options.length === 0 && <p className="rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">
          {result.unavailableReason ?? "Não foi possível calcular o frete para este CEP."} <Link href="/institucional/contato" className="ui-link">Fale conosco</Link> para combinar o envio.</p>}
        {result?.ok === true && result.options.length > 0 && result.unavailableReason && <p className="rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">As outras formas de entrega não estão disponíveis agora: {result.unavailableReason}</p>}
        {result?.ok === true && result.options.length > 0 && <ul className="grid max-w-md gap-1.5">
          {result.options.map((o) => (<li key={o.id} className="flex items-start justify-between gap-3 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">
            <span className="min-w-0"><span className="block font-medium">{o.name}</span>
              {(etaLabel(o.etaDays, o.estimated) || o.note) && <span className="block text-xs text-st-muted">{[etaLabel(o.etaDays, o.estimated), o.note].filter(Boolean).join(" · ")}</span>}</span>
            <span className="shrink-0 font-semibold tabular-nums">{shippingPriceLabel(o)}</span></li>))}
          <li className="px-1 pt-1 text-xs text-st-muted">Estimativa. O valor final é confirmado no checkout.</li>
        </ul>}
      </div>
    </>}
  </details>);
}
