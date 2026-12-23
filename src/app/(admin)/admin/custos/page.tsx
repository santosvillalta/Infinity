import Link from "next/link";
import { SuccessToast } from "@/components/admin/toast";
import { requireCurrentUser } from "@/lib/auth";
import { requirePermission } from "@/modules/auth/rbac";
import { listCostOverview } from "@/modules/costs/cost-overview.service";
import { money, pct } from "@/components/admin/finance-ui";
import { PageHeader, Section, StatCard, Feedback, FilterTabs, EmptyState, DataTable, THead, TH, TBody, TR, TD, Badge, Input, Button, Toolbar } from "@/components/admin/ui";
import { cn } from "@/components/admin/ui/cn";
import { COST_SITUATION, costCounts, costSituation, filterCostRows, type CostRow } from "@/components/admin/finance-model";
import { setCostAction } from "./actions";
import { ImpactPanel } from "@/components/admin/impact-panel";

export const dynamic = "force-dynamic";

const href = (q: string | undefined, situacao: string | undefined) => {
  const p = new URLSearchParams(); if (q) p.set("q", q); if (situacao) p.set("situacao", situacao);
  return `/admin/custos${p.size ? `?${p}` : ""}`;
};

/** Uma linha por opção de venda: preço no site, custo do pacote e margem (a conta é a da tela de Preços — `estimateMargin`). */
function OfferLine({ o }: { o: CostRow["offers"][number] }) {
  if (o.priceCents === null) return <li className="flex flex-wrap gap-x-2"><span className="font-medium">{o.label}</span><span className="text-ad-muted">sem preço no site (a margem não é estimada)</span></li>;
  const loss = o.profitCents !== null && o.profitCents < 0;
  return (<li className="flex flex-wrap items-baseline gap-x-2">
    <span className="font-medium">{o.label}</span>
    <span className="tabular-nums">preço {money(o.priceCents)}</span>
    <span className="tabular-nums text-ad-muted">· custo do pacote {o.costPerPackCents === null ? "desconhecido" : money(o.costPerPackCents)}</span>
    {o.profitCents === null ? <span className="text-ad-warning">· margem desconhecida</span>
      : <span className={cn("tabular-nums", loss ? "font-semibold text-ad-danger" : o.belowMinimum ? "text-ad-warning" : "text-ad-ink-2")}>· margem {money(o.profitCents)} ({pct(o.marginRatio)}){loss ? " — prejuízo" : o.belowMinimum ? " — abaixo do mínimo" : ""}</span>}
  </li>);
}

/**
 * Custo por unidade base, vigente hoje. Informar novo custo cria nova vigência (a partir de agora); o passado não muda.
 * Visual do painel (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md): a leitura vem de `listCostOverview` (a tela não lê o
 * banco direto) e a margem de `estimateMargin`, a mesma conta da tela de Preços — nenhuma regra de dinheiro nova.
 */
export default async function CostsPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string; q?: string; situacao?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "costs.read");
  const { erro, ok, q, situacao } = await searchParams; const canWrite = user.permissions.includes("costs.write");
  const all = await listCostOverview(user);
  const counts = costCounts(all);
  const rows = filterCostRows(all, { q, situacao });
  const sit = (Object.keys(COST_SITUATION) as (keyof typeof COST_SITUATION)[]).find((k) => COST_SITUATION[k].filter === situacao);
  const tabs = [
    { label: "Todos", value: "", href: href(q, undefined), count: counts.total },
    { label: "Sem custo", value: "sem-custo", href: href(q, "sem-custo"), count: counts.semCusto },
    { label: "Prejuízo", value: "prejuizo", href: href(q, "prejuizo"), count: counts.prejuizo },
    { label: "Abaixo do mínimo", value: "abaixo-do-minimo", href: href(q, "abaixo-do-minimo"), count: counts.abaixoMinimo },
    { label: "Sem preço no site", value: "sem-preco", href: href(q, "sem-preco"), count: counts.semPreco },
  ];

  return (<div>
    <PageHeader title="Custos" description="Custo por unidade (pixel = por pixel, não por kit). Um novo custo vale a partir de agora; vendas anteriores mantêm o custo da época." />
    {erro && <Feedback kind="error">{erro}</Feedback>}{ok && <SuccessToast text="Custo registrado — vale a partir de agora; vendas anteriores mantêm o custo da época." />}

    <section aria-label="Resumo dos custos" className="grid grid-cols-2 gap-3 xl:grid-cols-5">
      <StatCard label="Produtos" value={counts.total} hint={`${counts.comCusto} com custo`} />
      <StatCard label="Sem custo" value={counts.semCusto} tone={counts.semCusto ? "warning" : undefined} href={href(q, "sem-custo")}
        hint={counts.semCusto ? "as vendas deles ficam com margem desconhecida em Faturamento e lucro" : "todos têm custo"} />
      <StatCard label="Prejuízo" value={counts.prejuizo} tone={counts.prejuizo ? "danger" : undefined} href={href(q, "prejuizo")} hint="preço abaixo do custo + encargos" />
      <StatCard label="Abaixo do mínimo" value={counts.abaixoMinimo} tone={counts.abaixoMinimo ? "warning" : undefined} href={href(q, "abaixo-do-minimo")} hint="margem abaixo da configurada" />
      <StatCard label="Sem preço no site" value={counts.semPreco} href={href(q, "sem-preco")} hint="a margem não é estimada" />
    </section>

    {canWrite && <div className="mb-3 mt-4"><ImpactPanel action="cost.set" /></div>}

    <Section landmark title="Produtos" description="Custo atual por unidade base e, por opção de venda, o preço no site e a margem estimada (frete fora: é por pedido).">
      <Toolbar>
        <form action="/admin/custos" method="get" role="search" aria-label="Buscar produto" className="flex flex-wrap items-end gap-2">
          {situacao && <input type="hidden" name="situacao" value={situacao} />}
          <label className="text-xs text-ad-muted">Buscar por nome ou código<Input name="q" defaultValue={q ?? ""} placeholder="Ex.: P3.9 ou PIX-P39" className="mt-1 w-64 max-w-full" /></label>
          <Button type="submit" variant="secondary">Buscar</Button>
          {(q || situacao) && <Link href="/admin/custos" className="inline-flex min-h-10 items-center text-sm text-ad-muted underline sm:min-h-8">Limpar</Link>}
        </form>
      </Toolbar>
      <FilterTabs items={tabs} current={sit ? COST_SITUATION[sit].filter : ""} />

      {rows.length === 0 ? <EmptyState title="Nenhum produto neste filtro" description={all.length === 0 ? "Ainda não há produtos cadastrados." : "Tire o filtro ou a busca para ver todos os produtos."} /> : (
        <DataTable caption="Custo, preço e margem por produto">
          <THead><TH>Produto</TH><TH>Situação</TH><TH>Custo atual</TH><TH>Opções de venda no site</TH>{canWrite && <TH>Novo custo</TH>}</THead>
          <TBody>{rows.map((p) => { const s = COST_SITUATION[costSituation(p)];
            return (<TR key={p.productId} className="align-top">
              <TD m="title"><Link href={`/admin/produtos/${p.productId}`} className="hover:underline"><span className="font-mono text-xs text-ad-muted">{p.sku}</span> {p.name}</Link>
                {p.kind === "bundle" && <span className="ml-1 text-xs text-ad-muted">(kit — soma dos componentes)</span>}</TD>
              <TD m="badge"><Badge tone={s.tone}>{s.label}</Badge></TD>
              <TD label="Custo atual" className="whitespace-nowrap tabular-nums">{p.unitCostCents == null ? <span className="font-medium text-ad-warning">sem custo</span> : `${money(p.unitCostCents)} / ${p.baseUnit}`}</TD>
              <TD label="Opções de venda no site" m="wide" className="min-w-[18rem]">{p.offers.length === 0 ? <span className="text-ad-muted">sem opção de venda ativa</span>
                : <ul className="grid gap-1 text-sm">{p.offers.map((o) => <OfferLine key={o.offerId} o={o} />)}</ul>}</TD>
              {/* L3: largura mínima — antes o campo virava um quadradinho com "R:" no computador */}
              {canWrite && <TD label="Novo custo" m="wide" className="min-w-[15rem]">{p.kind === "simple" ? (
                <form action={setCostAction} className="grid w-full grid-cols-[minmax(7rem,1fr)_auto] gap-1.5" aria-label={`Novo custo de ${p.name}`}>
                  <input type="hidden" name="productId" value={p.productId} />
                  <Input name="cost" inputMode="decimal" placeholder="R$" aria-label="Novo custo por unidade (R$)" required />
                  <Button type="submit" variant="secondary" size="sm" className="self-center">Salvar</Button>
                  <Input name="note" placeholder="obs. (opcional)" aria-label="Observação do custo" className="col-span-2" />
                </form>) : <span className="text-xs text-ad-muted">kit: informe o custo das peças</span>}</TD>}
            </TR>); })}</TBody>
        </DataTable>)}
    </Section>
  </div>);
}
