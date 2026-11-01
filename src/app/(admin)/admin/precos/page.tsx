import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { requirePermission } from "@/modules/auth/rbac";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { listZeroedOffers, publicOfferPriceMany } from "@/modules/pricing/pricing.service";
import { PageHeader, StatCard, FilterTabs, Input, Button, Badge, ButtonLink, EmptyState, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";

/**
 * Preços (26A.3c — visual): cards de situação (sem preço, em promoção), filtros por aba, tabela que vira cartão no
 * celular. Referência do Mercado Livre continua SÓ referência (nunca copiada); a diferença site × ML aparece em texto.
 * Mesmas consultas e mesma permissão de antes; nada é alterado nesta tela (alterar = página da oferta).
 */
export default async function PricesPage({ searchParams }: { searchParams: Promise<{ q?: string; sem?: string; promo?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "products.write"); const sp = await searchParams;
  const offers = await db.productOffer.findMany({ where: { product: { deletedAt: null, ...(sp.q ? { OR: [{ name: { contains: sp.q, mode: "insensitive" } }, { sku: { contains: sp.q.toUpperCase() } }] } : {}) } },
    include: { product: { select: { sku: true, name: true, status: true } }, channelPrices: { where: { channel: { code: "site" } } }, listings: { select: { externalPriceCents: true, externalPromoPriceCents: true }, take: 1 } }, orderBy: [{ product: { sku: "asc" } }, { packQty: "asc" }] });
  // o preço de todas as opções de uma vez, com a mesma regra da loja (B-4 da revisão do #169)
  const priceOf = await publicOfferPriceMany(offers.map((o) => o.id));
  const zeroed = new Map((await listZeroedOffers()).map((z) => [z.offerId, z]));   // M-3: "sem preço" que na verdade é preço R$ 0,00
  const rows = offers.map((o) => ({ o, price: priceOf.get(o.id) ?? null }));
  const filtro = sp.sem === "1" ? "sem" : sp.promo === "1" ? "promo" : "";
  const shown = filtro === "sem" ? rows.filter((r) => !r.price) : filtro === "promo" ? rows.filter((r) => r.price?.onSale) : rows;
  const semPreco = rows.filter((r) => !r.price).length; const emPromo = rows.filter((r) => r.price?.onSale).length;
  const q = sp.q ? `&q=${encodeURIComponent(sp.q)}` : "";

  return (<div>
    <PageHeader title="Preços" description="Preço de venda no site, por opção de compra. O preço do Mercado Livre aparece só como referência — nunca é copiado." />
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard accent="var(--ad-c-revenue)" label="Opções de compra" value={rows.length} hint="produto × embalagem" href="/admin/precos" />
      <StatCard accent="var(--ad-success)" label="Com preço" value={rows.length - semPreco} hint="vendáveis no site" />
      <StatCard accent="var(--ad-warning)" label="Sem preço" value={semPreco} hint={semPreco ? "não aparecem para compra" : "tudo precificado"} href="/admin/precos?sem=1" tone={semPreco ? "warning" : undefined} />
      <StatCard accent="var(--ad-c-profit)" label="Em promoção agora" value={emPromo} hint="preço promocional valendo" href="/admin/precos?promo=1" tone={emPromo ? "success" : undefined} />
    </div>

    <div className="flex flex-wrap items-start justify-between gap-3">
      <FilterTabs current={filtro} items={[{ label: "Todas", value: "", href: `/admin/precos?${q.slice(1)}`, count: rows.length },
        { label: "Sem preço", value: "sem", href: `/admin/precos?sem=1${q}`, count: semPreco }, { label: "Em promoção", value: "promo", href: `/admin/precos?promo=1${q}`, count: emPromo }]} />
      <form className="mb-4 flex w-full gap-2 sm:w-auto" role="search">
        {filtro === "sem" && <input type="hidden" name="sem" value="1" />}{filtro === "promo" && <input type="hidden" name="promo" value="1" />}
        <Input name="q" defaultValue={sp.q} placeholder="Produto ou SKU" aria-label="Buscar produto ou SKU" className="sm:w-64" /><Button type="submit" variant="secondary">Buscar</Button>
      </form>
    </div>

    {shown.length === 0 ? <EmptyState title={filtro === "sem" ? "Tudo com preço" : "Nada encontrado"} description={filtro ? "Nenhuma opção de compra nesta visão." : "Tente outro nome ou SKU."} />
      : <div className="rounded-xl border border-ad-line bg-ad-raised px-4 shadow-[var(--ad-shadow)] max-md:border-0 max-md:bg-transparent max-md:px-0 max-md:shadow-none">
        <DataTable caption="Preços por opção de compra"><THead><TH>Produto</TH><TH>Opção</TH><TH>Preço no site</TH><TH>Mercado Livre (referência)</TH><TH className="text-right">Ação</TH></THead>
          <TBody>{shown.map(({ o, price }) => {
            const ml = o.listings[0]?.externalPriceCents != null ? (o.listings[0].externalPromoPriceCents ?? o.listings[0].externalPriceCents) : null;
            const diff = price && ml ? (price.unitPriceCents - ml) / ml : null;
            return (<TR key={o.id}>
              <TD label="Produto"><span className="block font-medium">{o.product.name}</span><span className="font-mono text-xs text-ad-muted">{o.product.sku}</span>
                {o.product.status !== "active" && <span className="ml-2"><Badge>fora da loja</Badge></span>}</TD>
              <TD label="Opção">{o.label}</TD>
              <TD label="Preço no site">{price ? <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold tabular-nums">{formatBRL(price.unitPriceCents)}</span>
                  {price.onSale && <><span className="text-xs text-ad-muted line-through tabular-nums">{formatBRL(price.regularPriceCents)}</span><Badge tone="success">promoção</Badge></>}</span>
                : <Badge tone="warning">{zeroed.get(o.id) ? (zeroed.get(o.id)!.reason === "promotion" ? `zerado pela promoção "${zeroed.get(o.id)!.promotionName ?? "vigente"}"` : "preço em R$ 0,00") : "sem preço"}</Badge>}</TD>
              <TD label="Mercado Livre">{ml == null ? <span className="text-ad-muted">—</span> : <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="tabular-nums text-ad-ink-2">{formatBRL(ml)}</span>
                {diff != null && Math.abs(diff) >= 0.005 && <span className={`text-xs font-medium ${diff < 0 ? "text-ad-success" : "text-ad-warning"}`}>
                  {diff < 0 ? "▼" : "▲"} site {Math.abs(diff * 100).toFixed(0)}% {diff < 0 ? "mais barato" : "mais caro"}</span>}</span>}</TD>
              <TD label="Ação" className="md:text-right"><ButtonLink href={`/admin/precos/${o.id}`} size="sm" variant={price ? "secondary" : "primary"} aria-label={`${price ? "Alterar" : "Definir"} preço de ${o.product.name} (${o.label})`}>{price ? "Alterar" : "Definir preço"}</ButtonLink></TD>
            </TR>); })}</TBody></DataTable></div>}
    <p className="mt-3 text-xs text-ad-muted">O preço do Mercado Livre é só referência — nunca é copiado automaticamente. Anúncios e site têm preços independentes. <Link href="/admin/promocoes" className="ui-link">Promoções</Link> ficam na central própria.</p>
  </div>);
}
