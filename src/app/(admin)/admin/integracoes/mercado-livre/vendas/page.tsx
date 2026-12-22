import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { formatBRL } from "@/lib/money";
import { listMirrorOrders, parseOrderFilter } from "@/modules/marketplace/ml-mirror.service";
import { PageHeader, Card, Badge, FilterTabs, EmptyState } from "@/components/admin/ui";
import { ML_ORDER_STATUS } from "../labels";

export const dynamic = "force-dynamic";

const quando = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Vendas do Mercado Livre (Etapa 1, PR E1-b — MERCADO_LIVRE_INTEGRACAO.md §6.2 e §5.8): o ESPELHO dos pedidos lidos do ML. O dinheiro
 * dessas vendas fica no ML; aqui nada é cobrado, estornado nem registrado sozinho no Financeiro (D-4 liga no PR E1-c). Valor que o ML
 * não informou aparece como "desconhecido", nunca como zero. Do comprador, só o apelido do ML.
 */
export default async function MlOrdersPage({ searchParams }: { searchParams: Promise<{ filtro?: string; dias?: string }> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const filter = parseOrderFilter(sp.filtro);
  const days = Number(sp.dias) || 7;
  const { rows, days: d, lastPollAt } = await listMirrorOrders(user, { filter, days });
  const href = (f: string, dd = d) => `/admin/integracoes/mercado-livre/vendas?filtro=${f}&dias=${dd}`;

  return (<div>
    <PageHeader title="Vendas do Mercado Livre" breadcrumbs={[{ label: "Integrações", href: "/admin/integracoes" }, { label: "Vendas do Mercado Livre" }]}
      description={`Lidas do Mercado Livre a cada 10 minutos (última leitura: ${lastPollAt ? lastPollAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "ainda não"}). O dinheiro dessas vendas continua todo no Mercado Livre.`} />
    <FilterTabs label="Período" current={String(d)} items={[7, 30, 90].map((x) => ({ label: `Últimos ${x} dias`, value: String(x), href: href(filter, x) }))} />
    <FilterTabs label="Filtrar vendas" current={filter} items={[
      { label: "Todas", value: "todas", href: href("todas") }, { label: "Pagas", value: "pagas", href: href("pagas") },
      { label: "Canceladas", value: "canceladas", href: href("canceladas") }, { label: "Com item sem produto da loja", value: "sem-produto", href: href("sem-produto") },
    ]} />

    {rows.length === 0 ? <EmptyState title="Nenhuma venda do Mercado Livre neste período" description="As vendas aparecem depois que a conta é conectada e a leitura roda (Integrações)." /> : (
      <ul className="grid gap-3">{rows.map((o) => {
        const st = ML_ORDER_STATUS[o.status] ?? { label: o.status, tone: "neutral" as const };
        // r231 M-1: tarifa só é "conhecida" se o pedido está completo (total conhecido) E todo item trouxe a tarifa
        const fee = o.itemsGrossCents != null && o.items.every((i) => i.saleFeeCents != null) ? o.items.reduce((s, i) => s + (i.saleFeeCents ?? 0), 0) : null;
        const nick = (o.buyerRef as { nickname?: string } | null)?.nickname ?? null;
        return (<li key={o.id}><Card className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><p className="font-mono text-sm">#{o.externalOrderId}</p>
              <p className="text-xs text-ad-muted">{quando(o.orderedAt)}{o.packId && <> · carrinho #{o.packId}</>}{nick && <> · comprador {nick}</>}</p></div>
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
          <ul className="mt-3 grid gap-1 text-sm">{o.items.map((i) => (
            <li key={i.id} className="flex flex-wrap justify-between gap-2">
              <span className="min-w-0">{i.quantity} × {i.title} {i.variant?.product
                ? <>→ <Link className="ui-link" href={`/admin/produtos/${i.variant.productId}`}>{i.variant.product.sku}</Link></>
                : <Badge tone="warning">Sem produto da loja</Badge>}</span>
              <span className="tabular-nums">{formatBRL(i.unitPriceCents * i.quantity)}</span>
            </li>))}</ul>
          <dl className="mt-3 grid gap-x-6 gap-y-1 border-t border-ad-line pt-3 text-xs text-ad-muted sm:grid-cols-2">
            <div><dt className="inline">Total dos itens: </dt><dd className="inline tabular-nums text-ad-ink">{o.itemsGrossCents != null ? formatBRL(o.itemsGrossCents) : "desconhecido"}</dd></div>
            <div><dt className="inline">Tarifa informada no pedido: </dt><dd className="inline tabular-nums">{fee != null ? formatBRL(fee) : "desconhecida"}</dd></div>
            <div><dt className="inline">Frete pago pelo vendedor: </dt><dd className="inline">{o.sellerShippingCents != null ? formatBRL(o.sellerShippingCents) : "desconhecido"}</dd></div>
            <div><dt className="inline">Em Faturamento e lucro: </dt><dd className="inline">{o.channelOrder ? "registrado" : "não registrado sozinho — confira em Importar vendas do ML"}</dd></div>
          </dl>
          {/* PR D: o e-mail de venda traz o dono até aqui; daqui ele abre a venda no ML (endereço montado só com o número, só dígitos) */}
          {/^\d{1,20}$/.test(o.externalOrderId) && <p className="mt-2 text-xs"><a className="ui-link" href={`https://www.mercadolivre.com.br/vendas/${o.externalOrderId}/detalhe`} target="_blank" rel="noopener noreferrer">Abrir esta venda no Mercado Livre ↗</a></p>}
        </Card></li>);
      })}</ul>)}
  </div>);
}
