import Link from "next/link";
import { Star } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { listProducts } from "@/modules/products/products.service";
import { ButtonLink, Input, Select, Button, StatusBadge, PageHeader, Toolbar, FieldLabel, DataTable, THead, TH, TBody, TR, TD, EmptyState, Badge, Card } from "@/components/admin/ui";
import { productStatusLabels } from "@config/labels";
import { quickProductAction } from "./actions";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { PageFeedback } from "@/components/admin/page-feedback";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const canWrite = user.permissions.includes("products.write");
  const qs = (() => { const u = new URLSearchParams(); for (const k of ["q", "status", "review", "page"]) if (sp[k]) u.set(k, sp[k]!); const t = u.toString(); return t ? `?${t}` : ""; })();
  const { items, total, page, pageSize } = await listProducts(user, { q: sp.q, status: sp.status, needsReview: sp.review === "1" ? true : undefined, page: sp.page });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div>
      <PageHeader title="Produtos" description={`${total} produto(s) no catálogo. Publique um produto para que ele apareça na loja.`}
        actions={<ButtonLink href="/admin/produtos/novo">Novo produto</ButtonLink>} />
      <PageFeedback sp={sp} />
      <form><Toolbar>
        <FieldLabel label="Buscar" className="w-full max-w-xs"><Input name="q" defaultValue={sp.q} placeholder="Nome, código ou identificador antigo" /></FieldLabel>
        <FieldLabel label="Situação" className="w-44"><Select name="status" defaultValue={sp.status ?? ""}>
          <option value="">Todas</option>
          {Object.entries(productStatusLabels).map(([v, l]) => <option key={v} value={v}>{l.label}</option>)}
        </Select></FieldLabel>
        <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" name="review" value="1" defaultChecked={sp.review === "1"} className="h-4 w-4" /> Só os que precisam de revisão</label>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </Toolbar></form>
      <Card className="p-4">
        <DataTable caption="Produtos do catálogo">
          <THead><TH>Produto</TH><TH className="md:max-xl:hidden">Código</TH><TH className="md:max-xl:hidden">Categoria</TH><TH className="md:max-xl:hidden">Opções de venda</TH><TH>Situação</TH><TH>Ações</TH></THead>
          <TBody>{items.map((p) => (
            <TR key={p.id}>
              <TD label="Produto" m="title"><Link href={`/admin/produtos/${p.id}`} className="font-medium text-sky-800 underline-offset-2 hover:underline dark:text-sky-300">{p.name}</Link>
                {p.kind === "bundle" && <span className="ml-2 text-xs text-slate-500">kit</span>}
                {p.needsReview && <Badge tone="warning">Revisar</Badge>}
                {/* telas médias (notebook, zoom do Windows): código, categoria e opções numa linha sob o nome; a partir de 900 px as ações cabem numa linha (abaixo, com o menu aberto, podem quebrar em vez de a tabela rolar de lado) */}
                <span className="mt-0.5 hidden text-xs text-ad-muted md:block xl:hidden"><span className="font-mono">{p.sku}</span> · {p.category?.name ?? "sem categoria"} · {p.offers.map((o) => o.label).join(", ") || "sem opções de venda"}</span></TD>
              <TD label="Código" m="meta" className="md:max-xl:hidden"><span className="font-mono text-xs">{p.sku}</span></TD>
              <TD label="Categoria" className="md:max-xl:hidden">{p.category?.name ?? "—"}</TD>
              <TD label="Opções de venda" className="md:max-xl:hidden">{p.offers.map((o) => o.label).join(", ") || "—"}</TD>
              <TD label="Situação" m="badge"><StatusBadge value={p.status} dict={productStatusLabels} /></TD>
              <TD label="Ações">{canWrite && <div className="flex flex-wrap items-center gap-1 min-[900px]:flex-nowrap min-[900px]:whitespace-nowrap">
                {/* prévia UI/UX: ordem fixa em todas as linhas (consultas → destaque → publicação) e destaque com texto, não só ☆ */}
                <ButtonLink size="sm" variant="ghost" href={`/admin/produtos/${p.id}?aba=venda`}>Preço</ButtonLink>
                <ButtonLink size="sm" variant="ghost" href={`/admin/produtos/${p.id}?aba=estoque`}>Estoque</ButtonLink>
                <form action={quickProductAction}><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$qs" value={qs} /><input type="hidden" name="op" value="feature" /><input type="hidden" name="value" value={String(!p.isFeatured)} /><Button size="sm" variant="ghost" type="submit" aria-label={p.isFeatured ? `Remover destaque de ${p.name}` : `Destacar ${p.name}`} title={p.isFeatured ? "Em destaque na Home — clique para remover" : "Mostrar na Home em destaque"}><Star aria-hidden="true" className={p.isFeatured ? "h-3.5 w-3.5 fill-current" : "h-3.5 w-3.5"} />{p.isFeatured ? "Destaque" : "Destacar"}</Button></form>
                {p.status !== "active" && p.status !== "archived" && <form action={quickProductAction}><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$qs" value={qs} /><input type="hidden" name="op" value="publish" /><Button size="sm" variant="secondary" type="submit">Publicar</Button></form>}
                {p.status === "active" && <form action={quickProductAction}><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$qs" value={qs} /><input type="hidden" name="op" value="unpublish" /><ConfirmButton variant="secondary" message={`Tirar “${p.name}” da loja?`}>Tirar da loja</ConfirmButton></form>}
              </div>}</TD>
            </TR>))}</TBody>
        </DataTable>
        {items.length === 0 && <EmptyState title="Nenhum produto encontrado"
          description={sp.q || sp.status ? "Tente outro termo ou remova os filtros." : "Cadastre seu primeiro produto para começar a montar o catálogo."}
          action={<ButtonLink href="/admin/produtos/novo">Novo produto</ButtonLink>} />}
      </Card>
      {pages > 1 && <div className="mt-3 flex gap-2 text-sm">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Link key={n} href={`?q=${sp.q ?? ""}&status=${sp.status ?? ""}&page=${n}`} className={n === page ? "font-bold" : "underline"}>{n}</Link>)}</div>}
    </div>
  );
}
