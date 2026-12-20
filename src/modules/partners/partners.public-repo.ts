/**
 * Leitura PÚBLICA do parceiro (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md): o único ponto da loja que lê a tabela `partners`.
 * Devolve o cupom junto porque o % e o ativo/pausado/datas moram nele (uma fonte de verdade); quem decide se vale é `partners.service`.
 */
import { db } from "@/lib/db";

export function findPartnerBySlug(slug: string) {
  return db.partner.findUnique({ where: { slug }, select: { id: true, slug: true, name: true, cookieDays: true, display: true,
    coupon: { select: { code: true, type: true, value: true, isActive: true, startsAt: true, endsAt: true } } } });
}
