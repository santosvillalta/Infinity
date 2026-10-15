import { requireCurrentUser } from "@/lib/auth";
import { requirePermission } from "@/modules/auth/rbac";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { costAt, bundleCostAt } from "@/modules/costs/costs.service";
import { Alert, btnGhost, input } from "@/components/admin/ui";
import { setCostAction } from "./actions";
import { PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";

/** Custo por unidade base, vigente hoje. Informar novo custo cria nova vigência (a partir de agora); o passado não muda. */
export default async function CostsPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "costs.read");
  const { erro, ok } = await searchParams; const canWrite = user.permissions.includes("costs.write");
  const products = await db.product.findMany({ where: { deletedAt: null }, select: { id: true, sku: true, name: true, kind: true, baseUnit: true }, orderBy: { sku: "asc" } });
  const rows = await Promise.all(products.map(async (p) => ({ ...p, cost: p.kind === "bundle" ? await bundleCostAt(p.id) : await costAt(p.id) })));
  return (<div><PageHeader title="Custos" description="Custo por unidade (pixel = por pixel, não por kit). Um novo custo vale a partir de agora; vendas anteriores mantêm o custo da época." />
    {erro && <Alert kind="error">{erro}</Alert>}{ok && <Alert kind="ok">Custo registrado — vale a partir de agora; vendas anteriores mantêm o custo da época.</Alert>}
    {canWrite && <div className="mb-3"><ImpactPanel action="cost.set" /></div>}
    <table className="w-full text-sm"><thead><tr className="border-b text-left opacity-70"><th className="py-1">Produto</th><th>Custo atual</th>{canWrite && <th>Novo custo</th>}</tr></thead><tbody>
      {rows.map((p) => <tr key={p.id} className="border-b border-black/5"><td className="py-1.5"><span className="font-mono text-xs opacity-70">{p.sku}</span> {p.name}{p.kind === "bundle" && <span className="ml-1 text-xs opacity-60">(kit — soma dos componentes)</span>}</td>
        <td>{p.cost == null ? <span className="rounded bg-amber-200 px-1 text-xs text-amber-900">sem custo</span> : `${formatBRL(p.cost)} / ${p.baseUnit}`}</td>
        {canWrite && <td>{p.kind === "simple" && <form action={setCostAction} className="flex gap-1"><input type="hidden" name="productId" value={p.id} /><input name="cost" inputMode="decimal" placeholder="R$" className={`${input} w-28`} required /><input name="note" placeholder="obs." className={`${input} w-40`} /><button className={btnGhost}>Salvar</button></form>}</td>}</tr>)}
    </tbody></table></div>);
}
