/**
 * Link de parceiro — leitura PÚBLICA (docs/03-funcionalidades/LINK_PARCEIRO.md). Quem chama (rota do link, páginas e actions da loja) lê o
 * cookie; aqui ele é conferido (assinatura + validade) e o parceiro é procurado no banco. Só parceiro com o cupom ATIVO conta: pausado ou
 * apagado = como se não houvesse cookie (sem desconto, sem faixa, sem marca).
 */
import { findPartnerBySlug } from "./partners.public-repo";
import { decodePartnerCookie } from "./partner-cookie";
import { normalizePartnerSlug } from "./partner-link";
import { storedDisplay, type PartnerPositions } from "./partner-display";
import { partnerLook, type PartnerLook } from "./partner-look";
import { partnerUntilLabel } from "./partner-rules";

/**
 * O parceiro do clique, já conferido. `couponCode` é INTERNO (vai ao motor de cupom, nunca ao navegador). `expiresAt` = o que acabar
 * PRIMEIRO, o clique ou a data de fim do cadastro (`endsWithPartner`; exclusiva, como no motor) — r250 M-1: a tela nunca promete além disso.
 */
export type PartnerContext = { id: string; slug: string; name: string; percent: number; couponCode: string; expiresAt: Date; endsWithPartner: boolean; positions: PartnerPositions; look: PartnerLook };
/** O que o navegador pode ver (faixa, página do produto, carrinho): nome, %, validade, posições e a aparência (textos, cor, logo) — nada interno. */
export type PublicPartner = { name: string; percent: number; expiresAt: string; positions: PartnerPositions; look: PartnerLook };

/** Parceiro ATIVO agora: cupom ligado, percentual, > 0 e dentro das datas de início/fim (as mesmas regras de data do motor de cupom). */
async function activeBySlug(slug: string, now: Date) {
  const p = await findPartnerBySlug(slug);
  if (!p || !p.coupon.isActive || p.coupon.type !== "percent" || p.coupon.value <= 0) return null;
  if (p.coupon.startsAt && p.coupon.startsAt > now) return null;
  if (p.coupon.endsAt && p.coupon.endsAt <= now) return null;
  return p;
}

/** Cookie do clique → parceiro ativo, ou null (forjado, adulterado, vencido, apelido que não existe, parceiro pausado). */
export async function resolvePartnerClick(raw: string | null | undefined, now = new Date()): Promise<PartnerContext | null> {
  const click = decodePartnerCookie(raw, now);
  if (!click) return null;
  const p = await activeBySlug(click.slug, now);
  if (!p) return null;
  const { endsAt } = p.coupon; const endsWithPartner = !!endsAt && endsAt < click.expiresAt;
  const expiresAt = endsWithPartner ? endsAt! : click.expiresAt;
  const d = storedDisplay(p.display);
  return { id: p.id, slug: p.slug, name: p.name, percent: p.coupon.value, couponCode: p.coupon.code, expiresAt, endsWithPartner, positions: d.positions,
    look: partnerLook(d, partnerUntilLabel({ expiresAt, endsWithPartner })) };
}

/** Rota do link: o apelido vale (parceiro ativo)? Devolve os dias do clique; senão null (o link segue sem nada e sem erro). */
export async function partnerForLink(rawSlug: unknown, now = new Date()): Promise<{ slug: string; cookieDays: number } | null> {
  const slug = normalizePartnerSlug(rawSlug);
  if (!slug) return null;
  const p = await activeBySlug(slug, now);
  return p ? { slug: p.slug, cookieDays: p.cookieDays } : null;
}

export const toPublicPartner = (p: PartnerContext): PublicPartner => ({ name: p.name, percent: p.percent, expiresAt: p.expiresAt.toISOString(), positions: p.positions, look: p.look });
