import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { getImportReport } from "@/modules/imports/imports.service";
import { NotFoundError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { Section, Alert, btn, btnGhost } from "@/components/admin/ui";
import { applyAction, rollbackAction } from "../actions";
import { PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";

export const dynamic = "force-dynamic";

export default async function ImportDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const user = await requireCurrentUser();
  const { id } = await params; const { erro, ok } = await searchParams;
  let rel; try { rel = await getImportReport(user, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  const c = rel.counts;
  const problemas = rel.rows.filter((r) => r.status !== "ok");

  return (<div>
    <PageHeader title={rel.fileName} breadcrumbs={[{ label: "Importação", href: "/admin/importacao" }, { label: rel.fileName }]} />
    <p className="mb-3 text-sm opacity-70">{rel.status === "validated" ? "Prévia pronta — nada foi gravado ainda." : rel.status === "applied" ? `Aplicada em ${rel.appliedAt?.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : rel.status === "rolled_back" ? "Revertida" : rel.status}</p>
    {erro && <Alert kind="error">{erro}</Alert>}{ok && <Alert kind="ok">Concluído.</Alert>}

    {c && <Section title="Resumo">
      <div className="grid gap-2 text-sm md:grid-cols-4">
        <div>Linhas: <b>{c.rows}</b></div><div>Sem problema: <b>{c.ok}</b></div>
        <div>Avisos: <b>{c.warnings}</b></div><div>Erros: <b>{c.errors}</b></div>
        <div>Pedidos novos: <b>{c.ordersNew}</b></div><div>Já importados: <b>{c.ordersDuplicated}</b></div>
        <div>Itens sem custo: <b>{c.itemsWithoutCost}</b></div>
      </div>
      {c.errors > 0 && <Alert kind="warn">Pedidos com linha inválida não serão importados — corrija a origem ou cadastre o alias e reenvie o arquivo.</Alert>}
    </Section>}

    {rel.status === "validated" && <Section title="Confirmar importação">
      <form action={applyAction} className="grid gap-2"><input type="hidden" name="importId" value={rel.id} />
        <ImpactPanel action="import.apply" />
        <button className={btn}>Importar {c?.ordersNew ?? 0} pedido(s)</button></form>
      <p className="mt-2 text-xs opacity-60">Pedidos já existentes são ignorados. Nada é alterado no Mercado Livre.</p>
    </Section>}

    {rel.status === "applied" && <Section title="Pedidos importados">
      <table className="w-full text-sm"><tbody>{rel.orders.map((o) => (<tr key={o.externalOrderId} className="border-b border-black/5">
        <td className="py-1 font-mono text-xs">{o.externalOrderId}</td><td className="text-xs">{o.orderedAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</td>
        <td>{o.items} item(ns)</td><td className="text-right">{formatBRL(o.grossCents)}</td></tr>))}
        {rel.orders.length === 0 && <tr><td className="py-2 opacity-60">Nenhum pedido novo (todos já existiam).</td></tr>}</tbody></table>
      <form action={rollbackAction} className="mt-3 grid gap-2"><input type="hidden" name="importId" value={rel.id} />
        <ImpactPanel action="import.rollback" />
        <button className={btnGhost}>Desfazer esta importação</button></form>
    </Section>}

    {problemas.length > 0 && <Section title="Linhas que precisam de revisão">
      <table className="w-full text-sm"><thead><tr className="text-left opacity-70"><th>Linha</th><th>Situação</th><th>Problema</th><th>O que fazer</th></tr></thead><tbody>
        {problemas.map((r) => (<tr key={r.rowNumber} className="border-t border-black/5">
          <td className="py-1">{r.rowNumber}</td><td>{r.status === "error" ? "erro" : "aviso"}</td>
          <td>{r.problem}{r.aliasUsed && <span className="block text-xs opacity-60">alias: {r.aliasUsed}</span>}</td><td className="text-xs">{r.suggestion}</td></tr>))}
      </tbody></table>
    </Section>}
  </div>);
}
