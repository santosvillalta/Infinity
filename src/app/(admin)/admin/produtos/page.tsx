import Link from "next/link";
import { redirect } from "next/navigation";
import { Star } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { listProducts, productListOverview, visiblePlaceholders, placeholderSentence } from "@/modules/products/products.service";
import { ProductThumb } from "@/components/admin/product-thumb";
import { formatBRL } from "@/lib/money";
import { ButtonLink, Input, Select, Button, StatusBadge, PageHeader, Toolbar, FieldLabel, DataTable, THead, TH, TBody, TR, TD, EmptyState, Badge, Card } from "@/components/admin/ui";
import { productStatusLabels } from "@config/labels";
import { deleteProductAction, quickProductAction } from "./actions";
import { deletionBlockers } from "@/modules/products/delete-product";
import { DeleteProductButton } from "@/components/admin/delete-product-button";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ImpactPanel } from "@/components/admin/impact-panel";

/** Link de página que mantém os filtros (busca, situação, "precisam de revisão") e omite os vazios: `status=` vazio quebrava a lista. */
function pageHref(sp: Record<string, string | undefined>, n: number) {
  const u = new URLSearchParams();
  for (const k of ["q", "status", "review"]) if (sp[k]?.trim()) u.set(k, sp[k]!.trim());
  u.set("page", String(n));
  return `?${u.toString()}`;
}

/** R-227: abas "Produtos" e "Arquivados" (a segunda é o link antigo `?status=archived`); trocar de aba mantém a busca. */
function tabHref(sp: Record<string, string | undefined>, archived: boolean) {
  const u = new URLSearchParams(archived ? { status: "archived" } : {});
  for (const k of ["q", "review"]) if (sp[k]?.trim()) u.set(k, sp[k]!.trim());
  const t = u.toString(); return t ? `/admin/produtos?${t}` : "/admin/produtos";
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const canWrite = user.permissions.includes("products.write");
  const qs = (() => { const u = new URLSearchParams(); for (const k of ["q", "status", "review", "page"]) if (sp[k]) u.set(k, sp[k]!); const t = u.toString(); return t ? `?${t}` : ""; })();
  const archived = sp.status === "archived";
  const { items, total, page, pageSize, archivedTotal, archivedMatches } = await listProducts(user, { q: sp.q, status: sp.status, needsReview: sp.review === "1" ? true : undefined, page: sp.page });
  // o último da última página saiu (ex.: "Voltar para a lista"): vai para a página que ainda existe, em vez de uma lista vazia
  if (items.length === 0 && total > 0 && page > 1) {
    const to = new URLSearchParams(pageHref(sp, Math.ceil(total / pageSize)));
    for (const k of ["msg", "erro", "aviso", "ok"]) if (sp[k]) to.set(k, sp[k]!);   // a mensagem da ação segue junto (r265 B-1)
    redirect(`/admin/produtos?${to.toString()}`);
  }
  const overview = await productListOverview(user, items.map((p) => p.id));      // preço na loja e estoque disponível (só leitura)
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // R-227 B2: "Excluir" só na aba Arquivados e só para quem pode; o motivo que impede vem da mesma regra que o servidor aplica
  const canDelete = archived && user.permissions.includes("products.delete");
  const blockers = canDelete ? await deletionBlockers(user, items.map((p) => p.id)) : null;
  return (
    <div>
      <PageHeader title="Produtos" description={archived ? `${total} produto(s) arquivado(s). Ficam fora da loja e da lista de produtos.` : `${total} produto(s) no catálogo. Publique um produto para que ele apareça na loja.`}
        actions={<>{canWrite && <ButtonLink href="/admin/produtos/planilha" variant="secondary">Planilha (baixar e enviar)</ButtonLink>}<ButtonLink href="/admin/produtos/novo">Novo produto</ButtonLink></>} />
      <PageFeedback sp={sp} />
      <nav aria-label="Listas de produtos" className="mb-3 flex gap-1 border-b border-ad-line">
        {[{ label: "Produtos", on: !archived, href: tabHref(sp, false) }, { label: `Arquivados (${archivedTotal})`, on: archived, href: tabHref(sp, true) }].map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.on ? "page" : undefined}
            className={`inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm ${t.on ? "border-ad-ink font-medium text-ad-ink" : "border-transparent text-slate-600 dark:text-slate-400"}`}>{t.label}</Link>))}
      </nav>
      <form><Toolbar>
        <FieldLabel label="Buscar" className="w-full max-w-xs"><Input name="q" defaultValue={sp.q} placeholder="Nome, código ou identificador antigo" /></FieldLabel>
        {archived ? <input type="hidden" name="status" value="archived" /> : <FieldLabel label="Situação" className="w-44"><Select name="status" defaultValue={sp.status ?? ""}>
          <option value="">Todas</option>
          {Object.entries(productStatusLabels).filter(([v]) => v !== "archived").map(([v, l]) => <option key={v} value={v}>{l.label}</option>)}
        </Select></FieldLabel>}
        <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" name="review" value="1" defaultChecked={sp.review === "1"} className="h-4 w-4" /> Só os que precisam de revisão</label>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </Toolbar></form>
      {/* painel de impacto das ações rápidas das linhas (uma vez, não por linha) — config/admin-actions.ts */}
      {!archived && archivedMatches > 0 && <p className="mb-3 text-sm"><Link href={tabHref(sp, true)} className="ui-link">{archivedMatches === 1 ? "1 resultado em Arquivados" : `${archivedMatches} resultados em Arquivados`}</Link></p>}
      {canWrite && archived && items.length > 0 && <div className={`mb-3 grid gap-2 ${canDelete ? "md:grid-cols-2" : "md:max-w-xl"}`}>
        <div><p className="mb-1 text-xs font-medium">Voltar para a lista</p><ImpactPanel action="product.restore" compact /></div>
        {canDelete && <div><p className="mb-1 text-xs font-medium">Excluir</p><ImpactPanel action="product.delete" compact /></div>}
      </div>}
      {canWrite && !archived && items.length > 0 && <div className="mb-3 grid gap-2 md:grid-cols-2" role="group" aria-label="O que as ações rápidas fazem">
        <div><p className="mb-1 text-xs font-medium">Publicar</p><ImpactPanel action="product.publish" compact /></div>
        <div><p className="mb-1 text-xs font-medium">Tirar da loja</p><ImpactPanel action="product.unpublish" compact /></div>
      </div>}
      <Card className="p-4">
        <DataTable caption="Produtos do catálogo">
          {/* computador: código e categoria vão sob o nome (as colunas ficam só no cartão do celular), abrindo espaço para
              preço e estoque; telas médias: preço e estoque também sob o nome, para as ações caberem numa linha */}
          <THead><TH>Produto</TH><TH className="md:hidden">Código</TH><TH className="md:hidden">Categoria</TH><TH className="md:hidden">Opções de venda</TH><TH className="md:max-xl:hidden">Preço</TH><TH className="md:max-xl:hidden">Disponível</TH><TH>Situação</TH><TH>Ações</TH></THead>
          <TBody>{items.map((p) => { const o = overview[p.id]; const img = p.images[0];
            // fora da loja (rascunho, arquivado): o preço é o configurado, não o que um cliente vê
            const price = o?.price ? `${formatBRL(o.price.cents)} · ${o.price.offerLabel}${o.offers > 1 ? ` (+${o.offers - 1})` : ""}${p.status === "active" ? "" : " · configurado"}` : o ? "sem preço" : "—";
            const stock = o?.available != null ? `${o.available.toLocaleString("pt-BR")} disponíve${o.available === 1 ? "l" : "is"}` : "—";   // null = não deu para ler
            return (
            <TR key={p.id}>
              <TD label="Produto" m="title"><span className="flex items-center gap-3">
                <ProductThumb thumb={{ url: img?.url ?? null, categoryName: p.category?.name ?? null }} />
                <span className="min-w-0"><Link href={`/admin/produtos/${p.id}`} className="ui-link">{p.name}</Link>
                {p.kind === "bundle" && <span className="ml-2 text-xs text-slate-500">kit</span>}
                {(() => { const prov = visiblePlaceholders({ name: p.name, shortDescription: p.shortDescription, technicalHtml: p.technicalHtml, warrantyText: p.warrantyText,
                  seoTitle: p.seoTitle, seoDescription: p.seoDescription, brandName: p.brand?.name, offerLabels: p.offers.map((x) => x.label) });
                  // texto provisório também pede revisão (o cliente veria); o título diz o campo e o texto
                  return (p.needsReview || prov.length > 0) && <span title={prov.length ? `Texto provisório: ${placeholderSentence(prov)}` : undefined}><Badge tone="warning">{prov.length ? "Texto provisório" : "Revisar"}</Badge></span>; })()}
                <span className="mt-0.5 hidden text-xs text-ad-muted md:block"><span className="font-mono">{p.sku}</span> · {p.category?.name ?? "sem categoria"}</span>
                <span className="hidden text-xs text-ad-muted md:block xl:hidden">{price} · {stock}</span></span></span></TD>
              <TD label="Código" m="meta" className="md:hidden"><span className="font-mono text-xs">{p.sku}</span></TD>
              <TD label="Categoria" className="md:hidden">{p.category?.name ?? "—"}</TD>
              <TD label="Opções de venda" className="md:hidden">{p.offers.map((x) => x.label).join(", ") || "—"}</TD>
              <TD label="Preço" className="md:max-xl:hidden"><span className={o?.price ? "tabular-nums" : "text-xs text-ad-muted"}>{price}</span>{o?.price?.onSale && <Badge tone="info">promoção</Badge>}</TD>
              <TD label="Disponível" className="md:max-xl:hidden"><span className="tabular-nums">{stock}</span></TD>
              <TD label="Situação" m="badge"><StatusBadge value={p.status} dict={productStatusLabels} /></TD>
              <TD label="Ações">{canWrite && p.status === "archived" && <div className="flex flex-wrap items-center gap-1">
                <form action={quickProductAction}><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$qs" value={qs} /><input type="hidden" name="op" value="restore" /><Button size="sm" variant="secondary" type="submit" aria-label={`Voltar “${p.name}” para a lista`}>Voltar para a lista</Button></form>
                {blockers && <DeleteProductButton action={deleteProductAction} id={p.id} qs={qs} name={p.name} sku={p.sku} imageUrl={img?.url ?? null} categoryName={p.category?.name ?? null} blocker={blockers.get(p.id) ?? null} />}
              </div>}
                {canWrite && p.status !== "archived" && <div className="flex flex-wrap items-center gap-1 min-[900px]:flex-nowrap min-[900px]:whitespace-nowrap">
                {/* prévia UI/UX: ordem fixa em todas as linhas (consultas → destaque → publicação) e destaque com texto, não só ☆ */}
                <ButtonLink size="sm" variant="ghost" href={`/admin/produtos/${p.id}?aba=venda`}>Preço</ButtonLink>
                <ButtonLink size="sm" variant="ghost" href={`/admin/produtos/${p.id}?aba=estoque`}>Estoque</ButtonLink>
                <form action={quickProductAction}><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$qs" value={qs} /><input type="hidden" name="op" value="feature" /><input type="hidden" name="value" value={String(!p.isFeatured)} /><Button size="sm" variant="ghost" type="submit" aria-label={p.isFeatured ? `Remover destaque de ${p.name}` : `Destacar ${p.name}`} title={p.isFeatured ? "Em destaque na Home — clique para remover" : "Mostrar na Home em destaque"}><Star aria-hidden="true" className={p.isFeatured ? "h-3.5 w-3.5 fill-current" : "h-3.5 w-3.5"} />{p.isFeatured ? "Destaque" : "Destacar"}</Button></form>
                {p.status !== "active" && <form action={quickProductAction}><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$qs" value={qs} /><input type="hidden" name="op" value="publish" /><Button size="sm" variant="secondary" type="submit">Publicar</Button></form>}
                {p.status === "active" && <form action={quickProductAction}><input type="hidden" name="$id" value={p.id} /><input type="hidden" name="$qs" value={qs} /><input type="hidden" name="op" value="unpublish" /><ConfirmButton variant="secondary" message={`Tirar “${p.name}” da loja?`}>Tirar da loja</ConfirmButton></form>}
              </div>}</TD>
            </TR>); })}</TBody>
        </DataTable>
        {items.length === 0 && (archived
          ? <EmptyState title={sp.q || sp.review ? "Nenhum arquivado encontrado" : "Nenhum produto arquivado"}
              description={sp.q || sp.review ? "Tente outro termo ou remova os filtros." : "Produto arquivado aparece aqui, fora da lista de produtos."} />
          : <EmptyState title="Nenhum produto encontrado"
              description={sp.q || sp.status ? "Tente outro termo ou remova os filtros." : archivedTotal ? "Os produtos cadastrados estão em Arquivados." : "Cadastre seu primeiro produto para começar a montar o catálogo."}
              action={<ButtonLink href="/admin/produtos/novo">Novo produto</ButtonLink>} />)}
      </Card>
      {pages > 1 && <div className="mt-3 flex gap-2 text-sm">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Link key={n} href={pageHref(sp, n)} className={n === page ? "font-bold" : "ui-link"}>{n}</Link>)}</div>}
    </div>
  );
}
