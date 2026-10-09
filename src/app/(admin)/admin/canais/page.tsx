import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { getChannelsOverview, analyticsInput, CHANNEL_LABEL } from "@/modules/analytics/analytics.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { formatBRL } from "@/lib/money";
import { PageHeader, Section, Feedback, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { PeriodFilter, Delta, qs } from "@/components/admin/insights-ui";
import { pct1 } from "@/components/admin/analytics-ui";

export const dynamic = "force-dynamic";

/** Consolidado × canais. A linha TOTAL é a soma exata das linhas dos canais (mesma consulta). */
export default async function ChannelsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  let f = analyticsInput.parse(await searchParams); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = analyticsInput.parse({}); }
  const o = await getChannelsOverview(user, f);
  const base = { periodo: f.periodo, de: f.de, ate: f.ate };
  const linhas = [["site", o.current.site, o.previous.site], ["mercado_livre", o.current.mercado_livre, o.previous.mercado_livre], ["total", o.current.total, o.previous.total]] as const;
  const ind = (m: string, canal: "site" | "mercado_livre" | "total") => `/admin/indicadores/${m}${qs({ ...base, canal: canal === "total" ? "all" : canal })}`;
  return (<div>
    <PageHeader title="Desempenho por canal" description={`${o.range.label} · Total = Site Infinity + Mercado Livre. Nenhum canal é declarado “melhor”: compare pelos números.`} />
    {erro && <Feedback kind="error">{erro}</Feedback>}
    <PeriodFilter base="/admin/canais" f={f} />
    <Section title="Resultado por canal" description="Clique no nome do canal para a página dele, ou num valor para ver os pedidos que o formam.">
      <DataTable caption="Resultado por canal">
        <THead><TH>Canal</TH><TH>Faturamento</TH><TH>Pedidos</TH><TH>Unidades</TH><TH>Ticket médio</TH><TH>Tarifas e taxas</TH><TH>Frete (custo)</TH>{o.showCost && <TH>Lucro</TH>}{o.showCost && <TH>Margem</TH>}</THead>
        <TBody>{linhas.map(([k, m, p]) => (<TR key={k} className={k === "total" ? "font-semibold" : undefined}>
          <TD label="Canal">{k === "total" ? "Total" : <Link className="text-sky-800 underline-offset-2 hover:underline dark:text-sky-300" href={`/admin/canais/${k}${qs(base)}`}>{CHANNEL_LABEL[k]}</Link>}</TD>
          <TD label="Faturamento"><Link className="underline-offset-2 hover:underline" href={ind("faturamento", k)}>{formatBRL(m.revenueCents)}</Link><span className="block"><Delta cur={m.revenueCents} prev={p.revenueCents} /></span></TD>
          <TD label="Pedidos"><Link className="underline-offset-2 hover:underline" href={ind("pedidos", k)}>{m.orders}</Link></TD>
          <TD label="Unidades"><Link className="underline-offset-2 hover:underline" href={ind("itens", k)}>{m.units}</Link></TD>
          <TD label="Ticket médio"><Link className="underline-offset-2 hover:underline" href={ind("ticket", k)}>{m.avgTicketCents == null ? "—" : formatBRL(m.avgTicketCents)}</Link></TD>
          <TD label="Tarifas e taxas">{formatBRL(m.feesCents)}</TD>
          <TD label="Frete (custo)">{formatBRL(m.shippingCostCents)}</TD>
          {o.showCost && <TD label="Lucro"><Link className="underline-offset-2 hover:underline" href={ind("lucro", k)}>{m.profitCents == null ? "indisponível" : formatBRL(m.profitCents)}</Link></TD>}
          {o.showCost && <TD label="Margem">{pct1(m.marginRatio)}</TD>}
        </TR>))}</TBody>
      </DataTable>
      <p className="mt-2 text-xs text-slate-500">Lucro “indisponível” = há venda sem custo cadastrado no recorte; nunca é tratado como zero.</p>
    </Section>
  </div>);
}
