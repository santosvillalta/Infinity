import { notFound } from "next/navigation";
import { plural } from "@/lib/pt-format";
import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStock, listMovements } from "@/modules/inventory/inventory.service";
import { Section, Alert, btnGhost, input } from "@/components/admin/ui";
import { movementAction, countAction, reverseAction } from "../actions";
import { PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { movementOriginLabels, movementOriginText, movementTypeLabels } from "@config/labels";

export default async function StockDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const user = await requireCurrentUser(); const { id } = await params; const { erro } = await searchParams;
  const p = await db.product.findFirst({ where: { id, deletedAt: null }, select: { id: true, sku: true, name: true, kind: true, bundleStockMode: true, stockMin: true } });
  if (!p) notFound();
  const [stock, movements] = await Promise.all([getStock(id), listMovements(user, id)]);
  const derived = p.kind === "bundle" && p.bundleStockMode === "from_components";
  const canWrite = user.permissions.includes("inventory.write");
  return (<div><PageHeader title={p.name} breadcrumbs={[{ label: "Estoque", href: "/admin/estoque" }, { label: p.name }]} description={`Código ${p.sku}`} />
    {erro && <Alert kind="error">{erro}</Alert>}
    <Section title="Posição atual"><div className="flex gap-6 text-sm"><div>Em mãos <b>{stock.onHand}</b></div><div>Reservado <b>{stock.reserved}</b></div><div>Disponível <b>{stock.available}</b></div><div>Mínimo {p.stockMin}</div></div>
      {derived && <div className="mt-2 text-sm">{stock.components && stock.components.length > 0 ? <ul>{stock.components.map((c) => <li key={c.productId}>{c.quantityPerKit} × <span className="font-mono">{c.sku}</span> — disponível {c.available} → {plural(Math.floor(c.available / c.quantityPerKit), "kit", "kits")}</li>)}</ul> : <Alert kind="warn">Composição do kit ainda não confirmada — sem estoque calculável e sem reserva possível.</Alert>}</div>}
    </Section>
    {canWrite && !derived && <>
      {/* painel de impacto (config/admin-actions.ts): movimento e contagem viram registro novo no histórico */}
      <div className="mt-4"><ImpactPanel action="inventory.adjust" /></div>
      <Section title="Registrar movimento"><form action={movementAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="productId" value={p.id} />
        <label className="text-xs">Tipo<select name="type" className={input}><option value="in_">Entrada</option><option value="out">Saída</option><option value="adjustment">Ajuste (±)</option><option value="loss">Perda</option><option value="return_">Devolução</option></select></label>
        <label className="text-xs">Quantidade<input name="quantity" type="number" required className={input} /></label>
        <label className="text-xs">Observação<input name="note" className={`${input} min-w-[16rem]`} /></label>
        <button className={btnGhost}>Registrar</button></form></Section>
      <Section title="Inventário físico (contagem)"><form action={countAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="productId" value={p.id} />
        <label className="text-xs">Quantidade contada<input name="counted" type="number" min={0} required className={input} /></label><label className="text-xs">Observação<input name="note" className={input} /></label><button className={btnGhost}>Aplicar contagem</button>
        <span className="text-xs opacity-60">gera um único movimento com a diferença; o histórico nunca é editado</span></form></Section>
    </>}
    {canWrite && movements.length > 0 && <div className="mt-4"><p className="mb-1 text-xs font-medium">Estornar um movimento (botão em cada linha do histórico)</p><ImpactPanel action="inventory.reverse" compact /></div>}
    <Section title="Histórico (imutável)"><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left opacity-70"><th>Data</th><th>Tipo</th><th className="pr-4">Qtd</th><th>Origem</th><th>Obs.</th><th></th></tr></thead><tbody>
      {movements.map((m) => <tr key={m.id} className="border-t border-black/5"><td className="py-1 text-xs">{m.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</td><td>{movementTypeLabels[m.type] ?? "Movimento"}</td><td className={`pr-4 ${m.quantity < 0 ? "text-red-700" : "text-green-700"}`}>{m.quantity > 0 ? "+" : ""}{m.quantity}</td><td className="text-xs opacity-60" title={m.referenceType && !(m.referenceType in movementOriginLabels) ? m.referenceType : undefined}>{movementOriginText(m.referenceType)}</td><td className="text-xs">{m.note}</td>
        <td>{canWrite && !["sale", "cancellation"].includes(m.type) && <form action={reverseAction}><input type="hidden" name="productId" value={p.id} /><input type="hidden" name="movementId" value={m.id} /><input type="hidden" name="note" value="estorno pelo painel" /><button className="text-xs underline">estornar</button></form>}</td></tr>)}
      {movements.length === 0 && <tr><td colSpan={6} className="py-2 text-sm opacity-60">Nenhum movimento ainda. Faça uma entrada para informar o estoque.</td></tr>}
    </tbody></table></div></Section></div>);
}
