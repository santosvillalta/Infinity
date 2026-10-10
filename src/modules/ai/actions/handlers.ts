/**
 * HANDLERS DE EXECUÇÃO — Infinity AI (AI-05..AI-07). Um handler por ação executável. Tudo roda DENTRO da transação do
 * efeito aberta pelo executor (proposta já travada e com o epoch conferido):
 *  - `recheck(tx, p)`: trava os ALVOS (FOR UPDATE / FOR SHARE) e confere as condições lidas na prévia (`observed`).
 *    Divergiu ⇒ devolve o motivo e NADA é gravado (a proposta fecha como "mudou"). É a garantia final contra corrida:
 *    a reconferência fora da transação é só um filtro.
 *  - `execute(tx, user, p)`: chama a variante transacional do service de DOMÍNIO (mesmas regras, auditoria e travas do
 *    painel) com a marca idempotente da proposta, e devolve o efeito (tipo, id, link, resumo).
 *  - `findEffect(tx, id)`: rede de segurança da reconciliação (procura o efeito pela marca da proposta).
 * Nenhum handler chama a IA, a rede ou um provedor externo.
 */
import { Prisma, type Db } from "@/lib/db";
import { ConflictError } from "@/lib/errors";
import type { SessionUser } from "@/modules/auth/rbac";
import { createProductTx, updateProductTx } from "@/modules/products/products.service";
import { productInputSchema, productUpdateSchema } from "@/modules/products/products.schema";
import { preparedPublication, previewPromotion, savePromotionTx } from "@/modules/promotions/promotions.service";
import { channelPriceInputSchema, setChannelPriceTx } from "@/modules/pricing/pricing.service";
import { costAt } from "@/modules/costs/costs.service";
import { fmtStore, localToDate, toCents } from "@/modules/ai/agent/proposal-model";

type Tx = Prisma.TransactionClient | Db;
export type ProposalRow = { id: string; tool: string; toolVersion: number; params: Record<string, unknown>; observed: Record<string, unknown>; targets: { type: string; id?: string; sku: string; label: string }[] };
export type Effect = { type: string; id: string; href: string; summary: string };
/** `acks`: ciências marcadas pela pessoa na confirmação (códigos `ack:*` da prévia) */
export type ExecCtx = { user: SessionUser; acks: string[]; now: Date };
export type Handler = {
  recheck: (tx: Tx, p: ProposalRow, ctx: ExecCtx) => Promise<string | null>;
  execute: (tx: Tx, user: SessionUser, p: ProposalRow, ctx: ExecCtx) => Promise<Effect>;
  findEffect: (tx: Tx, proposalId: string) => Promise<Effect | null>;
};

const str = (v: unknown) => (typeof v === "string" ? v : null);
/** efeito de EDIÇÃO (sem linha nova): a auditoria do domínio gravada na mesma transação carrega o id da proposta */
async function auditedEffect(tx: Tx, action: string, entityType: string, proposalId: string, href: (id: string) => string, summary: string): Promise<Effect | null> {
  const [row] = await tx.$queryRaw<{ entity_id: string }[]>`SELECT entity_id FROM audit_logs WHERE action = ${action} AND entity_type = ${entityType} AND after->>'proposalId' = ${proposalId} LIMIT 1`;
  return row ? { type: entityType, id: row.entity_id, href: href(row.entity_id), summary } : null;
}

// ------------------------------------------------------------------ rascunho de produto (B)
const rascunhoProduto: Handler = {
  async recheck(tx, p) {
    const sku = str(p.params.sku); const slug = str(p.observed.slug);
    if (!sku || !slug) return "A proposta não tem SKU ou endereço válidos.";
    const [taken] = await tx.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM products WHERE sku = ${sku} OR slug = ${slug}`;
    if (Number(taken.n) > 0) return `O SKU ${sku} ou o endereço "${slug}" passou a ser usado por outro produto depois da prévia.`;
    for (const [table, key, label] of [["categories", "categoryId", "categoria"], ["brands", "brandId", "marca"]] as const) {
      const id = str(p.observed[key]);
      if (!id) continue;
      const rows = table === "categories"
        ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM categories WHERE id = ${id}::uuid AND is_active FOR SHARE`
        : await tx.$queryRaw<{ id: string }[]>`SELECT id FROM brands WHERE id = ${id}::uuid AND is_active FOR SHARE`;
      if (!rows.length) return `A ${label} escolhida na prévia não está mais ativa.`;
    }
    return null;
  },
  async execute(tx, user, p) {
    const slug = str(p.observed.slug)!;
    const input = productInputSchema.parse({ sku: str(p.params.sku), name: str(p.params.nome), slug, categoryId: str(p.observed.categoryId), brandId: str(p.observed.brandId),
      shortDescription: str(p.params.descricao_curta), needsReview: true });
    const created = await createProductTx(tx as Prisma.TransactionClient, user, input, slug, { sourceProposalId: p.id });
    return { type: "product", id: created.id, href: `/admin/produtos/${created.id}`, summary: `Rascunho criado: ${created.name} (SKU ${created.sku}) — não publicado, marcado para revisão.` };
  },
  async findEffect(tx, id) {
    const [row] = await tx.$queryRaw<{ id: string; name: string; sku: string }[]>`SELECT id, name, sku FROM products WHERE source_proposal_id = ${id}::uuid`;
    return row ? { type: "product", id: row.id, href: `/admin/produtos/${row.id}`, summary: `Rascunho criado: ${row.name} (SKU ${row.sku}).` } : null;
  },
};

// ------------------------------------------------------------------ texto do produto (B)
const editarTextoProduto: Handler = {
  async recheck(tx, p) {
    const id = str(p.observed.productId);
    if (!id) return "Produto da proposta não identificado.";
    const [cur] = await tx.$queryRaw<{ name: string; short_description: string | null; status: string; updated_at: Date; deleted_at: Date | null }[]>`
      SELECT name, short_description, status, updated_at, deleted_at FROM products WHERE id = ${id}::uuid FOR UPDATE`;
    if (!cur || cur.deleted_at) return "O produto foi removido depois da prévia.";
    if (cur.name !== p.observed.name || (cur.short_description ?? null) !== (p.observed.shortDescription ?? null) || cur.status !== p.observed.status
      || cur.updated_at.toISOString() !== p.observed.updatedAt) return "O produto foi editado depois da prévia (texto, situação ou outro campo). Nada foi sobrescrito.";
    return null;
  },
  async execute(tx, user, p) {
    const id = str(p.observed.productId)!;
    const patch = productUpdateSchema.parse({ ...(str(p.params.nome) ? { name: str(p.params.nome) } : {}), ...(p.params.descricao_curta != null ? { shortDescription: str(p.params.descricao_curta) } : {}) });
    const before = { name: p.observed.name, shortDescription: p.observed.shortDescription };
    const updated = await updateProductTx(tx as Prisma.TransactionClient, user, id, patch, before, { proposalId: p.id });
    return { type: "product", id, href: `/admin/produtos/${id}`, summary: `Texto atualizado: ${updated.name} (SKU ${updated.sku}).` };
  },
  findEffect: (tx, id) => auditedEffect(tx, "product.updated", "product", id, (x) => `/admin/produtos/${x}`, "Texto do produto atualizado."),
};

// ------------------------------------------------------------------ promoção (M) — AI-06
/** rascunho de domínio montado SÓ com os parâmetros normalizados da proposta (os ids vêm dos alvos resolvidos no preparo) */
function promoDraft(p: ProposalRow) {
  const ids = p.targets.map((t) => t.id).filter((x): x is string => !!x).sort();
  const inicio = str(p.params.inicio)!; const fim = str(p.params.fim)!;
  return { name: str(p.params.nome) ?? "Promoção", type: "percent" as const, value: Number(p.params.percentual), startsAt: localToDate(inicio), endsAt: localToDate(fim), scope: "products" as const, productIds: ids, origin: "manual" as const };
}
const promocao: Handler = {
  async recheck(tx, p, { user, now }) {
    const draft = promoDraft(p);
    // MESMA trava de todo escritor de preço/custo/promoção (§7.1): enquanto esta transação vive, nada muda nesses produtos
    await tx.$queryRaw`SELECT id FROM products WHERE id = ANY(${draft.productIds}::uuid[]) ORDER BY id FOR UPDATE`;
    const pv = await previewPromotion(user, draft, { now });
    if (pv.fingerprint !== p.observed.domainFingerprint) return "Preço, custo, estoque ou outra promoção desses produtos mudou desde a prévia.";
    if (pv.blockers.length) return `A prévia agora tem um bloqueio: ${pv.blockers[0].message}`;
    const min = p.params.margem_minima == null ? null : Number(p.params.margem_minima);
    if (min != null && pv.rows.some((r) => r.marginRatio == null || r.marginRatio * 100 < min)) return `Algum item ficou abaixo da margem mínima pedida (${min}%) ou sem margem calculável.`;
    return null;
  },
  async execute(tx, user, p, { acks, now }) {
    const draft = promoDraft(p);
    const pv = await previewPromotion(user, draft, { now });                    // produtos ainda travados por esta transação
    if (pv.fingerprint !== p.observed.domainFingerprint) throw new ConflictError("O impacto mudou desde a prévia. Nada foi publicado.", "fingerprint");
    const prep = preparedPublication(draft, pv, acks.filter((a) => a.startsWith("ack:")).map((a) => a.slice(4)));
    const r = await savePromotionTx(tx as Prisma.TransactionClient, user, prep, now, { sourceProposalId: p.id });
    const when = r.status === "scheduled" ? `agendada para ${fmtStore(draft.startsAt)}` : `valendo agora, até ${fmtStore(draft.endsAt)}`;
    return { type: "promotion", id: r.id, href: `/admin/promocoes/${r.id}`, summary: `Promoção publicada: ${draft.name} — ${draft.value}% em ${draft.productIds.length} produto(s), ${when} (horário de Brasília).` };
  },
  async findEffect(tx, id) {
    const [row] = await tx.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM promotions WHERE source_proposal_id = ${id}::uuid`;
    return row ? { type: "promotion", id: row.id, href: `/admin/promocoes/${row.id}`, summary: `Promoção publicada: ${row.name}.` } : null;
  },
};

// ------------------------------------------------------------------ preço por canal (M) — AI-06
const precoCanal: Handler = {
  async recheck(tx, p) {
    const productId = str(p.observed.productId); const offerId = str(p.observed.offerId);
    if (!productId || !offerId) return "Opção de venda da proposta não identificada.";
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
    const [cp] = await tx.$queryRaw<{ id: string; regular_price_cents: number; promo_price_cents: number | null; wholesale_price_cents: number | null; is_active: boolean; updated_at: Date }[]>`
      SELECT cp.id, cp.regular_price_cents, cp.promo_price_cents, cp.wholesale_price_cents, cp.is_active, cp.updated_at FROM channel_prices cp JOIN sales_channels c ON c.id = cp.channel_id
      WHERE cp.offer_id = ${offerId}::uuid AND c.code = 'site'`;
    const same = (cp?.id ?? null) === (p.observed.channelPriceId ?? null) && (cp?.regular_price_cents ?? null) === (p.observed.regularPriceCents ?? null)
      && (cp?.promo_price_cents ?? null) === (p.observed.promoPriceCents ?? null) && (cp?.wholesale_price_cents ?? null) === (p.observed.wholesalePriceCents ?? null)
      && (cp?.updated_at.toISOString() ?? null) === (p.observed.updatedAt ?? null);
    if (!same) return "O preço desta opção de venda foi alterado depois da prévia.";
    if (p.observed.unitCostCents != null && (await costAt(productId)) !== p.observed.unitCostCents) return "O custo do produto mudou depois da prévia (a margem mostrada não vale mais).";
    return null;
  },
  async execute(tx, user, p) {
    const offerId = str(p.observed.offerId)!;
    const [offer] = await tx.$queryRaw<{ id: string; product_id: string; min_qty: number; qty_step: number }[]>`SELECT id, product_id, min_qty, qty_step FROM product_offers WHERE id = ${offerId}::uuid`;
    const [cp] = await tx.$queryRaw<{ promo_price_cents: number | null; promo_starts_at: Date | null; promo_ends_at: Date | null; wholesale_price_cents: number | null; wholesale_min_qty: number | null; is_active: boolean }[]>`
      SELECT cp.promo_price_cents, cp.promo_starts_at, cp.promo_ends_at, cp.wholesale_price_cents, cp.wholesale_min_qty, cp.is_active FROM channel_prices cp JOIN sales_channels c ON c.id = cp.channel_id
      WHERE cp.offer_id = ${offerId}::uuid AND c.code = 'site'`;
    const cents = toCents(str(p.params.preco));
    if (!offer || cents == null) throw new ConflictError("A opção de venda ou o preço da proposta não é mais válido.", "offerId");
    // só o REGULAR muda: promocional manual, atacado e situação são mantidos exatamente como estão
    const input = channelPriceInputSchema.parse({ channelCode: "site", offerId, regularPriceCents: cents, promoPriceCents: cp?.promo_price_cents ?? null, promoStartsAt: cp?.promo_starts_at ?? null,
      promoEndsAt: cp?.promo_ends_at ?? null, wholesalePriceCents: cp?.wholesale_price_cents ?? null, wholesaleMinQty: cp?.wholesale_min_qty ?? null, isActive: cp?.is_active ?? true, reason: "manual" });
    const saved = await setChannelPriceTx(tx as Prisma.TransactionClient, user, input, { id: offer.id, productId: offer.product_id, minQty: offer.min_qty, qtyStep: offer.qty_step }, { proposalId: p.id });
    return { type: "channel_price", id: saved.id, href: `/admin/produtos/${offer.product_id}?aba=venda`, summary: `Preço atualizado no site: ${p.targets[0]?.label ?? "produto"} (${str(p.params.oferta) ?? "opção"}) agora custa R$ ${(cents / 100).toFixed(2).replace(".", ",")}.` };
  },
  findEffect: (tx, id) => auditedEffect(tx, "price.updated", "channel_price", id, () => "/admin/precos", "Preço atualizado no site.").then(async (e) => e ?? auditedEffect(tx, "price.created", "channel_price", id, () => "/admin/precos", "Preço criado no site.")),
};

/** Handlers por ação. Uma ação só é executável com política `executable` E handler aqui. */
export const HANDLERS: Readonly<Record<string, Handler>> = Object.freeze({ rascunho_produto: rascunhoProduto, editar_texto_produto: editarTextoProduto, promocao, preco_canal: precoCanal });
export const handlerOf = (tool: string): Handler | null => (Object.prototype.hasOwnProperty.call(HANDLERS, tool) ? HANDLERS[tool] : null);
