import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { listImports } from "@/modules/imports/imports.service";
import { Section, Alert, btn } from "@/components/admin/ui";
import { previewAction } from "./actions";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
const STATUS: Record<string, string> = { validating: "validando", validated: "prévia pronta", applied: "aplicada", failed: "falhou", rolled_back: "revertida" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const user = await requireCurrentUser();
  const { erro } = await searchParams;
  const imports = await listImports(user);
  return (<div>
    <PageHeader title="Importar vendas do Mercado Livre" description="Envie o arquivo, confira a prévia e só então confirme. Nada é gravado antes da sua confirmação." />
    {erro && <Alert kind="error">{erro}</Alert>}

    <Section title="Novo arquivo">
      <form action={previewAction} className="flex flex-wrap items-end gap-3">
        <input type="file" name="file" accept=".csv,text/csv" required className="text-sm" />
        <button className={btn}>Gerar prévia</button>
      </form>
      <p className="mt-2 text-xs opacity-60">CSV com as colunas: <code>date, line, sku, qty, unitPrice, fee, shipping</code> (opcional: <code>tax</code>). Datas em AAAA-MM-DD; frete pode ser negativo.</p>
    </Section>

    <Section title="Execuções">
      <table className="w-full text-sm"><thead><tr className="border-b text-left opacity-70"><th className="py-1">Arquivo</th><th>Quando</th><th>Linhas</th><th>Pedidos criados</th><th>Situação</th></tr></thead><tbody>
        {imports.map((i) => (<tr key={i.id} className="border-b border-black/5">
          <td className="py-1.5"><Link href={`/admin/importacao/${i.id}`} className="underline">{i.fileName}</Link></td>
          <td className="text-xs">{i.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</td>
          <td>{i.rows}{i.counts?.errors ? <span className="ml-1 text-xs text-amber-700">({i.counts.errors} com erro)</span> : null}</td>
          <td>{i.orders}</td><td>{STATUS[i.status] ?? i.status}</td></tr>))}
        {imports.length === 0 && <tr><td colSpan={5} className="py-2 opacity-60">Nenhuma importação ainda.</td></tr>}
      </tbody></table>
    </Section>
  </div>);
}
