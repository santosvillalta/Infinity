import { BadgePercent, Handshake } from "lucide-react";
import { formatBRL } from "@/lib/money";
import type { LookLogo, PartnerLook } from "@/modules/partners/partner-look";
import type { PartnerPrice } from "@/modules/partners/partner-price";
import { templateText, type TextValues } from "@/modules/partners/partner-text";
import { TemplateText } from "./partner-bits";
import { PartnershipSeal } from "./partner-price-tag";

/**
 * Peças de apresentação do desconto do PARCEIRO (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §4). Só texto: todo valor vem do servidor
 * (`getCart`/revisão). Usadas no carrinho e no checkout, para as duas telas falarem igual.
 */
export type CouponLike = { code: string | null; partner: { name: string; percent: number } | null } | null;
export type PartnerLike = { name: string; percent: number; applied: boolean; overriddenBy: string | null; dependsOnShipping?: boolean; look?: PartnerLook } | null;
type NoteSpot = "carrinho" | "checkout";
/** Valores das variáveis do aviso (PR 2): `{economia}` = o desconto do parceiro neste carrinho. */
const noteValues = (p: NonNullable<PartnerLike>, savingsCents: number): TextValues => ({ parceiro: p.name, desconto: `${p.percent}%`, validade: p.look?.untilLabel ?? "", economia: formatBRL(savingsCents) });

/** Rótulo da linha verde do desconto. */
export function discountRowLabel(c: CouponLike): string {
  if (c?.partner) return `Desconto parceiro ${c.partner.name} (${c.partner.percent}%)`;
  return c?.code ? `Desconto (cupom ${c.code})` : "Desconto";
}

/** Frase do parceiro abaixo do resumo: desconto automático, ou o cupom digitado que economiza mais (dono, 20/12: vale o maior; o caso em que o
 *  cupom perde é explicado na caixa do cupom, pelo `couponProblem`). */
export function partnerNoteText(p: PartnerLike, where: NoteSpot = "carrinho", savingsCents = 0): string | null {
  if (!p) return null;
  // frete grátis digitado, entrega ainda não escolhida — quem decide é o checkout; aqui não se promete nem um nem outro (r250 M-2)
  if (p.overriddenBy && p.dependsOnShipping) return `Seu cupom ${p.overriddenBy} é de frete grátis: o checkout compara o frete da entrega escolhida com o desconto ${p.name} (${p.percent}%) e aplica o maior. Vale um desconto por pedido.`;
  if (p.overriddenBy) return `Com o cupom ${p.overriddenBy} você economiza mais do que com o desconto ${p.name} (${p.percent}%), então vale ele. Vale um desconto por pedido.`;
  // o texto do painel (PR 2) só no desconto automático; os avisos acima explicam a regra e não são editáveis
  if (p.applied) return p.look ? templateText(p.look.texts[where], noteValues(p, savingsCents)) : `Desconto ${p.name} aplicado automaticamente: você não precisa digitar nenhum cupom.`;
  return null;
}

/** Onde a loja mostra o preço cortado antes do carrinho (PR 3, §17): uma posição do painel para cada. */
export type PriceSpot = "cartoes" | "produto";
/** Cartões e página do produto: o preço com o desconto do parceiro só aparece se ele for mesmo valer no carrinho (r250 B-2): some quando o cupom
 *  digitado venceu e enquanto o de frete grátis espera a entrega (o carrinho ainda não dá esse preço); com cupom que perdeu, continua. */
/** `seal`: o selo da parceria aparece neste lugar; `logo`: a do cadastro (null = o selo mostra o nome). */
export type ProductPartner = { name: string; percent: number; text?: string; seal?: boolean; logo?: LookLogo | null };
export function partnerForPrice(spot: PriceSpot, p: { name: string; percent: number; positions: Record<PriceSpot, boolean>; look?: PartnerLook } | null, cart: { overriddenBy: string | null } | null): ProductPartner | null {
  if (!p || !p.positions[spot] || cart?.overriddenBy) return null;
  // só para quem tem o cookie; o JSON-LD, os metadados e o feed continuam com o preço cheio
  return { name: p.name, percent: p.percent, ...(p.look ? { text: p.look.texts[spot], seal: p.look.seal[spot], logo: p.look.logo } : {}) };
}

/** Selo "Você economiza R$ X" (texto, não só cor — leitor de tela lê igual). */
export function SavingsBadge({ cents, className = "" }: { cents: number; className?: string }) {
  if (cents <= 0) return null;
  return (<p className={`inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-sm font-semibold text-green-800 dark:bg-green-950 dark:text-green-300 ${className}`} data-testid="selo-economia">
    <BadgePercent className="h-4 w-4" aria-hidden />Você economiza {formatBRL(cents)}</p>);
}

/** Página do produto: selo A + texto do painel + economia, com o MESMO valor do preço cortado (`deal`). Usada pela loja e pela prévia do painel. */
export function ProductPartnerNote({ partner, deal }: { partner: ProductPartner; deal: PartnerPrice }) {
  return (<div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm" data-testid="preco-parceiro">
    {partner.seal && <PartnershipSeal name={partner.name} logo={partner.logo ?? null} />}
    <span className="min-w-0 tabular-nums">{partner.text
      ? <TemplateText template={partner.text} values={{ parceiro: partner.name, desconto: `${partner.percent}%`, preco: formatBRL(deal.finalCents), economia: formatBRL(deal.discountCents) }} />
      : <>Preço com a parceria {partner.name} ({partner.percent}%)</>}</span>
    <SavingsBadge cents={deal.discountCents} /></div>);
}

/** Linhas do resumo do carrinho (produtos, desconto, frete, subtotal). Só mostra: os valores chegam prontos. Usada pela loja e pela prévia do painel. */
export function CartTotalRows({ items, subtotalCents, discountCents, totalCents, coupon }: { items: string; subtotalCents: number; discountCents: number; totalCents: number; coupon: CouponLike }) {
  return (<dl className="mt-4 grid gap-2 text-sm">
    <div className="flex justify-between gap-3"><dt>Produtos ({items})</dt><dd className="tabular-nums">{formatBRL(subtotalCents)}</dd></div>
    {coupon && discountCents > 0 && <div className="flex justify-between gap-3 text-green-700 dark:text-green-400" data-testid="linha-desconto"><dt>{discountRowLabel(coupon)}</dt><dd className="tabular-nums">−{formatBRL(discountCents)}</dd></div>}
    <div className="flex justify-between gap-3 text-st-muted"><dt>Frete</dt><dd>calculado no checkout</dd></div>
    <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-st-line pt-3"><dt className="font-semibold">Subtotal</dt><dd className="text-xl font-semibold tabular-nums">{formatBRL(totalCents)}</dd></div>
  </dl>);
}

/** Aviso do parceiro (desconto automático ou cupom no lugar). No automático, o texto do painel (com negrito) e o selo da parceria, se marcado. */
export function PartnerNote({ partner, where = "carrinho", savingsCents = 0, className = "" }: { partner: PartnerLike; where?: NoteSpot; savingsCents?: number; className?: string }) {
  const text = partnerNoteText(partner, where, savingsCents);
  if (!text || !partner) return null;
  const seal = partner.applied && partner.look?.seal[where];   // com um cupom no lugar, o aviso explica a regra, sem selo
  const custom = partner.applied && partner.look;
  return (<p role="status" className={`flex items-start gap-2 ${seal ? "flex-col" : ""} rounded-xl bg-st-soft px-3.5 py-2.5 text-sm ${className}`} data-testid="aviso-parceiro">
    {seal ? <PartnershipSeal name={partner.name} logo={partner.look!.logo} /> : <Handshake className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
    <span>{custom ? <TemplateText template={partner.look!.texts[where]} values={noteValues(partner, savingsCents)} /> : text}</span></p>);
}
