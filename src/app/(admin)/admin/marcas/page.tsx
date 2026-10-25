import { requireCurrentUser } from "@/lib/auth";
import { plural } from "@/lib/pt-format";
import { listBrands } from "@/modules/brands/brands.service";
import { Section, Alert, Button, Input, FieldLabel, StatCard, Badge, PageHeader, EmptyState } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { createBrandAction, updateBrandAction, deleteBrandAction } from "./actions";

/**
 * Marcas (26A.3c — visual): cards de situação, lista em cartões com edição recolhida e exclusão com confirmação só
 * quando a marca não tem produtos (o SERVIDOR continua recusando). Mesmas Server Actions e campos de antes.
 */
export default async function BrandsPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const user = await requireCurrentUser(); const { erro } = await searchParams;
  const brands = await listBrands(user);
  const canWrite = user.permissions.includes("products.write");
  const review = brands.filter((b) => b.needsReview).length; const active = brands.filter((b) => b.isActive).length;
  return (<div>
    <PageHeader title="Marcas" breadcrumbs={[{ label: "Categorias e marcas", href: "/admin/categorias" }, { label: "Marcas" }]} description="Fabricantes usados no catálogo." />
    {erro && <Alert kind="error">{erro}</Alert>}
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard accent="var(--ad-c-revenue)" label="Marcas" value={brands.length} />
      <StatCard accent="var(--ad-success)" label="Ativas" value={active} />
      <StatCard accent="var(--ad-muted)" label="Inativas" value={brands.length - active} />
      <StatCard accent="var(--ad-warning)" label="Para revisar" value={review} hint={review ? "nome/cadastro a conferir" : "nada pendente"} tone={review ? "warning" : undefined} />
    </div>

    {canWrite && <Section title="Nova marca" className="mt-0">
      <form action={createBrandAction} className="grid gap-3 sm:grid-cols-[minmax(0,24rem)_auto] sm:items-end">
        <FieldLabel label="Nome"><Input name="name" required placeholder="ex.: Novastar" /></FieldLabel>
        <Button type="submit">Criar marca</Button>
      </form>
    </Section>}

    <Section title="Todas as marcas">
      {brands.length === 0 ? <EmptyState title="Nenhuma marca" description="Crie a primeira marca acima." />
        : <ul className="grid gap-2 md:grid-cols-2">{brands.map((b) => (<li key={b.id} className="rounded-xl border border-ad-line bg-ad-raised p-3 shadow-[var(--ad-shadow)]" style={{ borderLeft: `3px solid var(--ad-${b.needsReview ? "warning" : b.isActive ? "c-revenue" : "line-strong"})` }}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><p className="break-words font-medium">{b.name}</p><p className="font-mono text-xs text-ad-muted">/{b.slug}</p></div>
            <p className="flex flex-wrap gap-1.5">{b.isActive ? <Badge tone="success">ativa</Badge> : <Badge>inativa</Badge>}{b.needsReview && <Badge tone="warning">revisar</Badge>}
              <Badge tone={b._count.products ? "info" : "neutral"}>{plural(b._count.products, "produto", "produtos")}</Badge></p>
          </div>
          {canWrite && <div className="mt-1 flex flex-wrap items-start gap-x-2">
            <details className="group open:w-full">
              <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-lg px-2 text-sm font-medium text-ad-ink-2 hover:bg-ad-subtle sm:min-h-8">Editar <span aria-hidden className="transition-transform group-open:rotate-90">›</span></summary>
              <form action={updateBrandAction} className="mt-2 grid gap-3 rounded-lg bg-ad-subtle p-3"><input type="hidden" name="$id" value={b.id} />
                <FieldLabel label="Nome"><Input name="name" defaultValue={b.name} required /></FieldLabel>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex min-h-11 items-center gap-2 sm:min-h-8"><input type="checkbox" name="isActive" defaultChecked={b.isActive} className="size-4" /> Ativa</label>
                  <label className="flex min-h-11 items-center gap-2 sm:min-h-8"><input type="checkbox" name="needsReview" defaultChecked={b.needsReview} className="size-4" /> Precisa revisar</label></div>
                <ImpactPanel action="brand.change" compact />
                <div><Button type="submit" size="sm">Salvar</Button></div></form>
            </details>
            {b._count.products === 0 ? <details className="group open:w-full">
              <summary className="inline-flex min-h-10 cursor-pointer list-none items-center rounded-lg px-2 text-sm font-medium text-ad-danger hover:bg-ad-danger-bg sm:min-h-8">Excluir…</summary>
              <form action={deleteBrandAction} className="mt-2 grid gap-2 rounded-lg border border-ad-danger/25 bg-ad-danger-bg/50 p-3 text-sm"><input type="hidden" name="$id" value={b.id} />
                <ImpactPanel action="brand.delete" compact />
                <p>Excluir <b>{b.name}</b>? Nenhum produto usa esta marca. Não dá para desfazer (crie de novo se precisar).</p>
                <div><Button type="submit" size="sm" variant="danger">Confirmar exclusão</Button></div></form>
            </details> : <span className="inline-flex min-h-10 items-center px-2 text-xs text-ad-muted sm:min-h-8">Com produtos: não pode ser excluída.</span>}
          </div>}
        </li>))}</ul>}
    </Section>
  </div>);
}
