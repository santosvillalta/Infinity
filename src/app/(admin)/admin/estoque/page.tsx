import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { listStockOverview } from "@/modules/inventory/inventory.service";
import { Button, Input, StatusBadge, PageHeader, Toolbar, FieldLabel, DataTable, THead, TH, TBody, TR, TD, EmptyState, Card, Badge } from "@/components/admin/ui";
import { productStatusLabels } from "@config/labels";

export default async function StockPage({ searchParams }: { searchParams: Promise<{ q?: string; low?: string; page?: string }> }) {
  const user = await requireCurrentUser(); const sp = await searchParams;
  // R-187: paginada (100 por página), estoque em lote — o mesmo padrão de páginas da lista de Produtos
  const { rows, total, page, pageSize } = await listStockOverview(user, { q: sp.q, lowOnly: sp.low === "1", page: Number(sp.page) || 1 });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const pageHref = (n: number) => { const u = new URLSearchParams(); if (sp.q) u.set("q", sp.q); if (sp.low === "1") u.set("low", "1"); if (n > 1) u.set("page", String(n)); const t = u.toString(); return t ? `?${t}` : "?"; };
  return (<div>
    <PageHeader title="Estoque" description="Disponível = em mãos − reservado para pedidos. Kits mostram o mínimo entre os componentes. O estoque anunciado no Mercado Livre não entra aqui." />
    <form><Toolbar>
      <FieldLabel label="Buscar" className="w-full max-w-xs"><Input name="q" defaultValue={sp.q} placeholder="Produto ou código" /></FieldLabel>
      <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" name="low" value="1" defaultChecked={sp.low === "1"} className="h-4 w-4" /> Só abaixo do mínimo</label>
      <Button type="submit" variant="secondary">Filtrar</Button>
    </Toolbar></form>
    <Card className="p-4">
      <DataTable caption="Posição de estoque">
        <THead><TH>Produto</TH><TH>Em mãos</TH><TH>Reservado</TH><TH>Disponível</TH><TH>Mínimo</TH><TH>Situação</TH></THead>
        <TBody>{rows.map((r) => (
          <TR key={r.id} className={r.stock.available <= r.stockMin ? "bg-amber-50/60 dark:bg-amber-950/20" : undefined}>
            <TD label="Produto" m="title"><Link href={`/admin/estoque/${r.id}`} className="ui-link">{r.name}</Link>
              <span className="ml-2 font-mono text-xs text-slate-500">{r.sku}</span>
              {r.kind === "bundle" && <span className="ml-1 text-xs text-slate-500">kit · {r.bundleStockMode === "own" ? "estoque próprio" : "derivado dos componentes"}</span>}</TD>
            <TD label="Em mãos">{r.stock.onHand}</TD>
            <TD label="Reservado">{r.stock.reserved}</TD>
            <TD label="Disponível"><span className="font-semibold">{r.stock.available}</span>{r.stock.available <= r.stockMin && <Badge tone="warning">No mínimo</Badge>}</TD>
            <TD label="Mínimo">{r.stockMin}</TD>
            <TD label="Situação" m="badge"><StatusBadge value={r.status} dict={productStatusLabels} /></TD>
          </TR>))}</TBody>
      </DataTable>
      {/* B-1/B-3 da revisão do #192: página além do fim não é "nenhum produto" — diz que a página está vazia e leva à última */}
      {rows.length === 0 && (total > 0
        ? <EmptyState title="Esta página está vazia" description={`A lista tem ${pages} ${pages === 1 ? "página" : "páginas"}.`} action={<Link href={pageHref(pages)} className="ui-link">Ir para a última página</Link>} />
        : <EmptyState title="Nenhum produto encontrado" description="Ajuste a busca ou cadastre produtos no catálogo." />)}
      {pages > 1 && <nav aria-label="Páginas do estoque" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">{total} produtos ·</span>
        {Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Link key={n} href={pageHref(n)} aria-current={n === page ? "page" : undefined} className={n === page ? "font-bold" : "ui-link"}>{n}</Link>)}</nav>}
    </Card></div>);
}
