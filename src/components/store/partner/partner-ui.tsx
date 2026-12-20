import { BadgePercent, Handshake } from "lucide-react";
import { formatBRL } from "@/lib/money";

/**
 * Peças de apresentação do desconto do PARCEIRO (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §4). Só texto: todo valor vem do servidor
 * (`getCart`/revisão). Usadas no carrinho e no checkout, para as duas telas falarem igual.
 */
export type CouponLike = { code: string | null; partner: { name: string; percent: number } | null } | null;
export type PartnerLike = { name: string; percent: number; applied: boolean; overriddenBy: string | null; dependsOnShipping?: boolean } | null;

/** Rótulo da linha verde do desconto. */
export function discountRowLabel(c: CouponLike): string {
  if (c?.partner) return `Desconto parceiro ${c.partner.name} (${c.partner.percent}%)`;
  return c?.code ? `Desconto (cupom ${c.code})` : "Desconto";
}

/** Frase do parceiro abaixo do resumo: desconto automático, ou o cupom digitado que vale no lugar. */
export function partnerNoteText(p: PartnerLike): string | null {
  if (!p) return null;
  // r250 M-2: frete grátis digitado, entrega ainda não escolhida — quem decide é o checkout; aqui não se promete nem um nem outro
  if (p.overriddenBy && p.dependsOnShipping) return `Seu cupom ${p.overriddenBy} é de frete grátis: ele vale se houver frete para zerar na entrega escolhida no checkout. Se não houver, vale o desconto ${p.name} (${p.percent}%). Vale um desconto por pedido.`;
  if (p.overriddenBy) return `Seu cupom ${p.overriddenBy} está valendo no lugar do desconto ${p.name}. Vale um desconto por pedido: para usar o desconto ${p.name} (${p.percent}%), remova o cupom.`;
  if (p.applied) return `Desconto ${p.name} aplicado automaticamente: você não precisa digitar nenhum cupom.`;
  return null;
}

/** Página do produto: o preço com o desconto do parceiro só aparece se ele for mesmo valer no carrinho (nenhum cupom no lugar — r250 B-2). */
export function partnerForProduct(p: { name: string; percent: number; positions: { produto: boolean } } | null, cart: { overriddenBy: string | null } | null): { name: string; percent: number } | null {
  return p && p.positions.produto && !cart?.overriddenBy ? { name: p.name, percent: p.percent } : null;
}

/** Selo "Você economiza R$ X" (texto, não só cor — leitor de tela lê igual). */
export function SavingsBadge({ cents, className = "" }: { cents: number; className?: string }) {
  if (cents <= 0) return null;
  return (<p className={`inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-sm font-semibold text-green-800 dark:bg-green-950 dark:text-green-300 ${className}`} data-testid="selo-economia">
    <BadgePercent className="h-4 w-4" aria-hidden />Você economiza {formatBRL(cents)}</p>);
}

/** Aviso do parceiro (desconto automático ou cupom no lugar). */
export function PartnerNote({ partner, className = "" }: { partner: PartnerLike; className?: string }) {
  const text = partnerNoteText(partner);
  if (!text) return null;
  return (<p role="status" className={`flex gap-2 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm ${className}`} data-testid="aviso-parceiro">
    <Handshake className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>{text}</span></p>);
}
