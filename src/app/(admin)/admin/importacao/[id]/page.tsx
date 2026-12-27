import { notFound } from "next/navigation";
import { SuccessToast } from "@/components/admin/toast";
import { requireCurrentUser } from "@/lib/auth";
import { getImportReport, getSalesPreview, listLinkableProducts } from "@/modules/imports/imports.service";
import { NotFoundError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { Section, Alert, btn, buttonVariants, DataTable, THead, TH, TBody, TR, TD, StatusBadge, EmptyState } from "@/components/admin/ui";
import { importProblemText, importRowStatusLabels, importStatusLabels, labelFor } from "@config/labels";
import { rollbackAction } from "../actions";
import { SalesPreview } from "./preview";
import { PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";

export const dynamic = "force-dynamic";
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
/** L3: "Desfazer esta importação" é irreversível — cara de ação de perigo (a ação e o painel de impacto não mudam). */
const btnDanger = buttonVariants({ variant: "danger", size: "sm" });

export default async function ImportDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const user = await requireCurrentUser();
  const { id } = await params; const { erro, ok } = await searchParams;
  let rel; try { rel = await getImportReport(user, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  // R-229: a prévia é calculada agora (vínculos, custos e vendas já registradas), não a foto de quando o arquivo foi enviado
  const [preview, products] = rel.status === "validated" ? await Promise.all([getSalesPreview(user, id), listLinkableProducts(user)]) : [null, []];
  const c = preview ? null : rel.counts;
  const problemas = preview ? [] : rel.rows.filter((r) => r.status !== "ok");

  return (<div>
    <PageHeader title={rel.fileName} breadcrumbs={[{ label: "Importar vendas do ML", href: "/admin/importacao" }, { label: rel.fileName }]} />
    <p className="mb-3 text-sm opacity-70">{rel.status === "validated" ? "Prévia do relatório de vendas. Nada foi gravado ainda." : rel.status === "applied" ? `Aplicada em ${rel.appliedAt?.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : rel.status === "rolled_back" ? "Revertida" : labelFor(importStatusLabels, rel.status).label}</p>
    {erro && <Alert kind="error">{erro}</Alert>}{ok && <SuccessToast text="Concluído." />}

    {c && <Section title="Resumo">
      <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
        <div>Linhas: <b>{c.rows}</b></div><div>Sem problema: <b>{c.ok}</b></div>
        <div>Avisos: <b>{c.warnings}</b></div><div>Erros: <b>{c.errors}</b></div>
        <div>Pedidos novos: <b>{c.ordersNew}</b></div><div>Já importados: <b>{c.ordersDuplicated}</b></div>
        <div>Itens sem custo: <b>{c.itemsWithoutCost}</b></div>
      </div>
      {c.errors > 0 && <Alert kind="warn">Pedidos com linha inválida não serão importados — corrija a origem ou cadastre o alias e reenvie o arquivo.</Alert>}
    </Section>}

    {preview && <SalesPreview importId={rel.id} preview={preview} products={products} />}

    {/* L3: tabelas do painel (colunas espaçadas; cartão no celular) */}
    {rel.status === "applied" && <Section title="Pedidos importados">
      {rel.orders.length === 0 ? <EmptyState title="Nenhum pedido novo (todos já existiam)." /> : (
      <DataTable caption="Pedidos importados">
        <THead><TH>Pedido no Mercado Livre</TH><TH>Data</TH><TH>Itens</TH><TH className="text-right">Valor</TH></THead>
        <TBody>{rel.orders.map((o) => (<TR key={o.externalOrderId}>
          <TD m="title" className="font-mono text-xs">{o.externalOrderId}</TD>
          <TD m="meta" className="text-xs">{o.orderedAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</TD>
          <TD label="Itens">{plural(o.items, "item", "itens")}</TD>
          <TD label="Valor" className="text-right tabular-nums">{formatBRL(o.grossCents)}</TD></TR>))}</TBody>
      </DataTable>)}
      <form action={rollbackAction} className="mt-3 grid gap-2"><input type="hidden" name="importId" value={rel.id} />
        <ImpactPanel action="import.rollback" />
        <button className={btnDanger}>Desfazer esta importação</button></form>
    </Section>}

    {problemas.length > 0 && <Section title="Linhas que precisam de revisão">
      <DataTable caption="Linhas que precisam de revisão">
        <THead><TH>Linha</TH><TH>Situação</TH><TH>Problema</TH><TH>O que fazer</TH></THead>
        <TBody>{problemas.map((r) => (<TR key={r.rowNumber}>
          <TD m="title" className="tabular-nums">Linha {r.rowNumber}</TD>
          <TD m="badge"><StatusBadge value={r.status} dict={importRowStatusLabels} /></TD>
          <TD label="Problema" m="wide">{importProblemText(r.problem)}{r.aliasUsed && <span className="mt-0.5 block break-all text-xs text-ad-muted">Identificador na planilha: {r.aliasUsed}</span>}</TD>
          <TD label="O que fazer" m="wide" className="text-xs">{r.suggestion}</TD></TR>))}</TBody>
      </DataTable>
    </Section>}
  </div>);
}
