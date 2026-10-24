import Link from "next/link";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { requirePermission } from "@/modules/auth/rbac";
import { listCatalogImports } from "@/modules/imports/catalog-import.service";
import { CATALOG_COLUMNS } from "@/modules/imports/catalog-sheet";
import { Alert, Badge, Button, PageHeader, Section, buttonVariants, DataTable, THead, TH, TBody, TR, TD, EmptyState } from "@/components/admin/ui";
import { previewCatalogAction } from "./actions";

export const dynamic = "force-dynamic";
const STATUS: Record<string, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  validating: { label: "lendo", tone: "neutral" }, validated: { label: "prévia pronta", tone: "info" }, applied: { label: "aplicada", tone: "success" },
  failed: { label: "falhou", tone: "danger" }, rolled_back: { label: "desfeita", tone: "warning" },
};
const when = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/**
 * Planilha de produtos (docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md): 1. baixar · 2. enviar · prévia (página da
 * importação) · aplicar com código · desfazer. Nada muda na loja ao enviar.
 */
export default async function CatalogSheetPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "products.write");
  const { erro } = await searchParams;
  const list = await listCatalogImports(user);
  const canCost = user.permissions.includes("costs.read");
  const cols = CATALOG_COLUMNS.filter((c) => canCost || !c.cost);
  return (<div>
    <PageHeader title="Planilha de produtos" breadcrumbs={[{ label: "Produtos", href: "/admin/produtos" }, { label: "Planilha" }]}
      description="Baixe a planilha, edite no Excel e envie de volta. Antes de qualquer mudança na loja, você confere tudo numa prévia." />
    {erro && <Alert kind="error">{erro}</Alert>}

    <div className="grid gap-x-4 lg:grid-cols-2">
      <Section title="1. Baixar a planilha" description="Abre no Excel. Uma linha por opção de venda (ex.: 100 unidades).">
        <div className="flex flex-wrap gap-2">
          <a href="/admin/produtos/planilha/baixar" download className={buttonVariants({ variant: "primary" })}><Download aria-hidden="true" className="h-4 w-4" />Baixar com os produtos atuais</a>
          <a href="/admin/produtos/planilha/baixar?modelo=1" download className={buttonVariants({ variant: "secondary" })}><FileSpreadsheet aria-hidden="true" className="h-4 w-4" />Modelo em branco</a>
        </div>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ad-ink-2">
          <li><b>Célula vazia não mexe</b> em nada. Para mudar, escreva o valor novo.</li>
          <li><b>Preço</b> é do pacote inteiro; <b>custo</b> é de uma peça só.</li>
          <li>Código (<code>sku</code>) novo cria um produto novo, que entra como <b>rascunho</b> e não aparece na loja até você publicar.</li>
          <li>Estoque: preencha <code>estoque_contado</code> com a contagem real; a loja registra a diferença, com histórico.</li>
          <li>Se o Excel mostrar o código de barras como <code>7,89E+12</code>, tudo bem: a loja reconhece e não mexe nele. Para <b>digitar</b> um código de barras, ou um código (<code>sku</code>) só com números, formate a coluna como <b>Texto</b> antes (botão direito → Formatar células → Texto).</li>
        </ul>
      </Section>

      <Section title="2. Enviar a planilha preenchida" description="No Excel: Arquivo → Salvar como → CSV. Até 1 MB e 2.000 linhas.">
        <form action={previewCatalogAction} className="grid gap-3">
          <label className="block space-y-1"><span className="block text-sm font-medium">Arquivo da planilha (.csv)</span>
            <input type="file" name="file" accept=".csv,text/csv" required className="block w-full rounded-lg border border-ad-line-strong bg-ad-raised p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ad-subtle file:px-3 file:py-1.5 file:text-sm" /></label>
          <div><Button type="submit"><Upload aria-hidden="true" className="h-4 w-4" />Ver prévia</Button></div>
        </form>
        <p className="mt-2 text-xs text-ad-muted">Enviar não muda nada na loja: primeiro aparece a prévia, linha por linha, com o “antes → depois”.</p>
      </Section>
    </div>

    <Section title="O que cada coluna faz">
      <details className="text-sm"><summary className="min-h-10 cursor-pointer py-2 font-medium">Ver as {cols.length} colunas</summary>
        <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {cols.map((c) => (<div key={c.key}><dt className="font-mono text-xs font-semibold">{c.key}{c.info && <span className="ml-1 font-sans font-normal text-ad-muted">(só informação)</span>}</dt><dd className="text-ad-ink-2">{c.help}</dd></div>))}
        </dl>
      </details>
    </Section>

    <Section title="Envios anteriores">
      {list.length === 0 ? <EmptyState title="Nenhuma planilha enviada ainda." description="Depois do primeiro envio, as prévias e o que foi aplicado aparecem aqui." /> : (
        <DataTable caption="Planilhas enviadas"><THead><TH>Arquivo</TH><TH>Quando</TH><TH>Situação</TH><TH>Resumo</TH></THead><TBody>
          {list.map((i) => (<TR key={i.id}>
            <TD m="title"><Link href={`/admin/produtos/planilha/${i.id}`} className="ui-link break-all">{i.fileName}</Link></TD>
            <TD label="Quando">{when(i.createdAt)}</TD>
            <TD label="Situação" m="badge"><Badge tone={STATUS[i.status]?.tone ?? "neutral"}>{STATUS[i.status]?.label ?? i.status}</Badge></TD>
            <TD label="Resumo">{i.counts ? `${i.counts.newProducts} novo(s) · ${i.counts.changedProducts} alterado(s)${i.counts.errorRows ? ` · ${i.counts.errorRows} linha(s) com erro` : ""}` : "—"}</TD>
          </TR>))}
        </TBody></DataTable>)}
    </Section>
  </div>);
}
