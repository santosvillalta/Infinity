import { FolderTree, Tag } from "lucide-react";
import { plural } from "@/lib/pt-format";
import { requireCurrentUser } from "@/lib/auth";
import { listCategories } from "@/modules/categories/categories.service";
import { Section, Alert, Button, Input, Select, FieldLabel, StatCard, Badge, ButtonLink, PageHeader, EmptyState } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { StepUpField } from "@/components/admin/step-up-field";
import { stepUpView } from "@/modules/auth/step-up";
import { createCategoryAction, updateCategoryAction, deleteCategoryAction } from "./actions";

/**
 * Categorias (26A.3c — visual): cards de situação, árvore (pai → filhas), edição recolhida por categoria e exclusão com
 * confirmação — só oferecida quando a categoria está vazia (o SERVIDOR continua recusando com produtos/subcategorias).
 * Mesmas Server Actions e mesmos campos (`$id`, name, sortOrder, isActive, parentId).
 */
export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const user = await requireCurrentUser(); const { erro } = await searchParams;
  const su = stepUpView(user);   // 2ª revisão do #69 (N-3): editar categoria pede o código
  const cats = await listCategories(user);
  const canWrite = user.permissions.includes("products.write");
  const roots = cats.filter((c) => !c.parentId || !cats.some((p) => p.id === c.parentId));
  const childrenOf = (id: string) => cats.filter((c) => c.parentId === id);
  const active = cats.filter((c) => c.isActive).length; const empty = cats.filter((c) => c._count.products === 0).length;

  const Row = ({ c, depth }: { c: (typeof cats)[number]; depth: number }) => {
    const deletable = c._count.products === 0 && c._count.children === 0;
    return (<li>
      <div className="rounded-xl border border-ad-line bg-ad-raised p-3 shadow-[var(--ad-shadow)]" style={depth ? { marginLeft: `${Math.min(depth, 3) * 1.25}rem`, borderLeft: "3px solid var(--ad-c-orders)" } : { borderLeft: "3px solid var(--ad-c-revenue)" }}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-medium">{depth ? <Tag aria-hidden className="h-4 w-4 text-ad-muted" /> : <FolderTree aria-hidden className="h-4 w-4 text-ad-muted" />}<span className="break-words">{c.name}</span>
              {c.isActive ? <Badge tone="success">visível na loja</Badge> : <Badge>oculta</Badge>}</p>
            <p className="mt-0.5 text-xs text-ad-muted"><span className="font-mono">/{c.slug}</span> · ordem {c.sortOrder}{c.parent ? ` · dentro de ${c.parent.name}` : ""}</p>
          </div>
          <p className="flex flex-wrap gap-1.5 text-xs">
            <Badge tone={c._count.products ? "info" : "warning"}>{c._count.products ? plural(c._count.products, "produto", "produtos") : "sem produtos"}</Badge>
            {c._count.children > 0 && <Badge>{plural(c._count.children, "subcategoria", "subcategorias")}</Badge>}</p>
        </div>
        {canWrite && <div className="mt-1 flex flex-wrap items-start gap-x-2">
          <details className="group open:w-full">
            <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-lg px-2 text-sm font-medium text-ad-ink-2 hover:bg-ad-subtle sm:min-h-8">Editar <span aria-hidden className="transition-transform group-open:rotate-90">›</span></summary>
            <form action={updateCategoryAction} className="mt-2 grid gap-3 rounded-lg bg-ad-subtle p-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto_auto] sm:items-end">
              <input type="hidden" name="$id" value={c.id} />
              <FieldLabel label="Nome"><Input name="name" defaultValue={c.name} required /></FieldLabel>
              <FieldLabel label="Ordem"><Input name="sortOrder" type="number" defaultValue={c.sortOrder} /></FieldLabel>
              <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9"><input type="checkbox" name="isActive" defaultChecked={c.isActive} className="size-4" /> Visível na loja</label>
              <Button type="submit" size="sm">Salvar</Button>
              <div className="sm:col-span-4"><StepUpField stepUp={su} id={`su-categoria-${c.id}`} /></div>
              <div className="sm:col-span-4"><ImpactPanel action="category.change" compact /></div>
            </form>
          </details>
          {deletable ? <details className="group open:w-full">
            <summary className="inline-flex min-h-10 cursor-pointer list-none items-center rounded-lg px-2 text-sm font-medium text-ad-danger hover:bg-ad-danger-bg sm:min-h-8">Excluir…</summary>
            <form action={deleteCategoryAction} className="mt-2 grid gap-2 rounded-lg border border-ad-danger/25 bg-ad-danger-bg/50 p-3 text-sm"><input type="hidden" name="$id" value={c.id} />
              <ImpactPanel action="category.delete" compact />
              <p>Excluir <b>{c.name}</b>? Ela está vazia (sem produtos nem subcategorias) e sai da navegação da loja.</p>
              <div><Button type="submit" size="sm" variant="danger">Confirmar exclusão</Button></div></form>
          </details> : <span className="inline-flex min-h-10 items-center px-2 text-xs text-ad-muted sm:min-h-8">Para excluir, mova antes os produtos e subcategorias.</span>}
        </div>}
      </div>
      {depth < 6 && childrenOf(c.id).length > 0 && <ul className="mt-2 grid gap-2">{childrenOf(c.id).map((k) => <Row key={k.id} c={k} depth={depth + 1} />)}</ul>}
    </li>);
  };

  return (<div>
    <PageHeader title="Categorias e marcas" description="Como os produtos ficam organizados na loja: categorias (navegação e filtros) e marcas (fabricantes)."
      actions={<ButtonLink href="/admin/marcas" variant="secondary" size="sm">Ver marcas</ButtonLink>} />
    {erro && <Alert kind="error">{erro}</Alert>}
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard accent="var(--ad-c-revenue)" label="Categorias" value={cats.length} hint={plural(roots.length, "principal", "principais")} />
      <StatCard accent="var(--ad-success)" label="Visíveis na loja" value={active} />
      <StatCard accent="var(--ad-muted)" label="Ocultas" value={cats.length - active} hint="não aparecem na navegação" />
      <StatCard accent="var(--ad-warning)" label="Sem produtos" value={empty} hint={empty ? "vazias na loja" : "todas com produtos"} tone={empty ? "warning" : undefined} />
    </div>

    {canWrite && <Section title="Nova categoria" className="mt-0">
      <form action={createCategoryAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_auto] sm:items-end">
        <FieldLabel label="Nome"><Input name="name" required placeholder="ex.: Módulos LED" /></FieldLabel>
        <FieldLabel label="Dentro de"><Select name="parentId"><option value="">— categoria principal —</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></FieldLabel>
        <FieldLabel label="Ordem"><Input name="sortOrder" type="number" defaultValue={0} /></FieldLabel>
        <Button type="submit">Criar categoria</Button>
      </form>
    </Section>}

    <Section title="Todas as categorias" description="Principais com as subcategorias logo abaixo. Ordem menor aparece primeiro na loja.">
      {cats.length === 0 ? <EmptyState title="Nenhuma categoria" description="Crie a primeira categoria acima." />
        : <ul className="grid gap-2">{roots.map((c) => <Row key={c.id} c={c} depth={0} />)}</ul>}
    </Section>
  </div>);
}
