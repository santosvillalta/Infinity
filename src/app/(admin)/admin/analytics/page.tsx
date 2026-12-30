import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { requireCurrentUser } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { db } from "@/lib/db";
import { getFunnel, analyticsInput } from "@/modules/analytics/analytics.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { PageHeader, Section, Feedback, ButtonLink } from "@/components/admin/ui";
import { PeriodFilter, qs } from "@/components/admin/insights-ui";
import { FunnelView, AnalyticsExtraFilters } from "@/components/admin/analytics-ui";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";

export default async function FunnelPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  let f = analyticsInput.parse(await searchParams); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = analyticsInput.parse({}); }
  const [r, categories] = await Promise.all([getFunnel(user, f), db.category.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  const produto = f.produto ? await db.product.findUnique({ where: { id: f.produto }, select: { name: true } }) : null;
  return (<div>
    <PageHeader title="Funil de compra" description={`Site ${brand.name} · ${r.range.label}${produto ? ` · ${produto.name}` : ""}`}
      actions={<><ButtonLink href={`/admin/analytics/produtos${qs(f)}`} variant="secondary" size="sm">Comparar produtos</ButtonLink><ButtonLink href="/admin/canais" variant="secondary" size="sm">Por canal</ButtonLink></>} />
    {erro && <Feedback kind="error">{erro} Mostrando os últimos 30 dias.</Feedback>}
    <PeriodFilter base="/admin/analytics" f={f} />
    <AnalyticsExtraFilters base="/admin/analytics" f={f} categories={categories} keep={{ periodo: f.periodo, de: f.de, ate: f.ate, produto: f.produto }} />
    {produto && <Feedback kind="info">Filtrado por produto. <Link className="ui-link" href={`/admin/analytics${qs({ ...f, produto: undefined })}`}>Remover filtro</Link></Feedback>}
    <Section title="Do interesse à compra" description="Cada etapa conta só as sessões que passaram pela anterior — por isso as taxas nunca passam de 100%. Clique numa etapa para ver de onde vêm as sessões.">
      <FunnelView funnel={r.current} previous={r.previous} stepHref={(s) => `/admin/analytics/etapa/${s}${qs(f)}`} />
    </Section>
    <Section title="Compras fora do funil">
      <p className="text-sm">{plural(r.untrackedPurchases, "pedido pago", "pedidos pagos")} no período sem sessão rastreada (visitante que recusou rastreio, pagou em outro aparelho ou comprou antes da coleta existir). Eles contam no faturamento — veja <Link className="ui-link" href={`/admin/indicadores/pedidos${qs({ ...f, canal: "site" })}`}>pedidos do site</Link>.</p>
    </Section>
    <p className="mt-4 text-xs text-slate-500">Mercado Livre não aparece aqui: a integração atual não fornece visitas nem carrinho. Veja o canal em <Link className="ui-link" href="/admin/canais/mercado_livre">Mercado Livre</Link>.</p>
  </div>);
}
