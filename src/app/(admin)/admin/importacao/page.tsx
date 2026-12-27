import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { listImports } from "@/modules/imports/imports.service";
import { Section, Alert, btn, DataTable, THead, TH, TBody, TR, TD, StatusBadge, EmptyState } from "@/components/admin/ui";
import { importStatusLabels } from "@config/labels";
import { previewAction } from "./actions";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const user = await requireCurrentUser();
  const { erro } = await searchParams;
  const imports = await listImports(user);
  return (<div>
    <PageHeader title="Importar vendas do Mercado Livre" description="Envie o relatório de vendas do Mercado Livre, confira a prévia e só então confirme. Nada é gravado antes da sua confirmação." />
    {erro && <Alert kind="error">{erro}</Alert>}

    <Section title="Novo arquivo">
      <form action={previewAction} className="flex flex-wrap items-end gap-3">
        <input type="file" name="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" required aria-label="Relatório de vendas (Excel ou CSV)" className="min-h-11 max-w-full text-sm" />
        <button className={btn}>Gerar prévia</button>
      </form>
      <p className="mt-2 text-xs text-ad-muted">O Excel do relatório de vendas, como o Mercado Livre entrega (até 1 MB). O nome, o documento e o endereço do comprador não são lidos, e o arquivo não fica guardado.</p>
      <p className="mt-1 text-xs text-ad-muted">Também aceita CSV com as colunas <code>date, line, sku, qty, unitPrice, fee, shipping</code> (opcionais: <code>tax, title, ref</code>).</p>
    </Section>

    {/* L3: tabela do painel (vira cartão no celular), situação em selo e âmbar do tema */}
    <Section title="Execuções">
      {imports.length === 0 ? <EmptyState title="Nenhuma importação ainda." /> : (
      <DataTable caption="Importações de vendas">
        <THead><TH>Arquivo</TH><TH>Quando</TH><TH>Linhas</TH><TH>Pedidos criados</TH><TH>Situação</TH></THead>
        <TBody>{imports.map((i) => (<TR key={i.id}>
          <TD m="title"><Link href={`/admin/importacao/${i.id}`} className="ui-link break-all">{i.fileName}</Link></TD>
          <TD m="meta" className="whitespace-nowrap text-xs">{i.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</TD>
          <TD label="Linhas" className="tabular-nums">{i.rows}{i.counts?.errors ? <span className="ml-1 whitespace-nowrap text-xs text-ad-warning">({i.counts.errors} com erro)</span> : null}</TD>
          <TD label="Pedidos criados" className="tabular-nums">{i.orders}</TD>
          <TD m="badge"><StatusBadge value={i.status} dict={importStatusLabels} /></TD></TR>))}</TBody>
      </DataTable>)}
    </Section>
  </div>);
}
