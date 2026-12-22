import Link from "next/link";
import { SuccessToast } from "@/components/admin/toast";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { requirePermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { getCatalogImportReport } from "@/modules/imports/catalog-import.service";
import { Alert, Badge, Button, FilterTabs, PageHeader, Section, StatCard } from "@/components/admin/ui";
import { cn } from "@/components/admin/ui/cn";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { StepUpField } from "@/components/admin/step-up-field";
import { applyCatalogAction, rollbackCatalogAction } from "../actions";

export const dynamic = "force-dynamic";
const KIND = { novo: { label: "novo", tone: "info" }, muda: { label: "muda", tone: "warning" }, igual: { label: "sem mudança", tone: "neutral" }, erro: { label: "erro", tone: "danger" } } as const;
const when = (d: Date | null) => d?.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) ?? "";

/**
 * Prévia e relatório de UMA planilha de produtos: resumo, mudanças grandes (com a caixa "Conferi"), aplicar com código, desfazer,
 * e as linhas como cartões (mesmo formato no computador e no celular; nada depende de passar o mouse).
 */
export default async function CatalogSheetReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; ok?: string; ver?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "products.write");
  const su = stepUpView(user);
  const { id } = await params; const { erro, ok, ver } = await searchParams;
  let rel; try { rel = await getCatalogImportReport(user, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  const c = rel.counts;
  const applicable = c ? c.newProducts + c.changedProducts : 0;
  // padrão: só o que pede atenção (muda ou erro); "Todas" mostra também as linhas sem mudança
  const filter = ver === "todas" || ver === "mudancas" || ver === "erros" || ver === "iguais" ? ver : "";
  const rows = rel.rows.filter((r) => filter === "todas" || (!filter ? r.kind !== "igual" : filter === "mudancas" ? r.kind === "novo" || r.kind === "muda" : filter === "erros" ? r.kind === "erro" : r.kind === "igual"));
  const conferi = (n: number) => (n === 1 ? "Conferi a mudança grande" : `Conferi as ${n} mudanças grandes`);
  const base = `/admin/produtos/planilha/${rel.id}`;
  const statusText = rel.status === "validated" ? (rel.expired ? "Prévia vencida (mais de 24 horas)" : "Prévia — nada mudou na loja ainda")
    : rel.status === "applied" ? `Aplicada em ${when(rel.appliedAt)}` : rel.status === "rolled_back" ? `Desfeita em ${when(rel.rolledBackAt)}` : rel.status;

  return (<div>
    <PageHeader title={rel.fileName} breadcrumbs={[{ label: "Produtos", href: "/admin/produtos" }, { label: "Planilha", href: "/admin/produtos/planilha" }, { label: rel.status === "validated" ? "Prévia" : "Relatório" }]}
      meta={<Badge tone={rel.status === "applied" ? "success" : rel.status === "rolled_back" ? "warning" : rel.expired ? "danger" : "info"}>{statusText}</Badge>}
      description={`Enviada em ${when(rel.createdAt)}.`} />
    {erro && <Alert kind="error">{erro}</Alert>}
    {ok === "aplicada" && <SuccessToast text="Planilha aplicada. Os produtos novos estão como rascunho: publique cada um na tela do produto." />}
    {ok === "desfeita" && <SuccessToast text="Planilha desfeita. Veja abaixo o que voltou e o que ficou como está." />}

    {c && <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <StatCard label="Produtos novos" value={c.newProducts} hint="entram como rascunho" />
      <StatCard label="Produtos alterados" value={c.changedProducts} hint={`${c.prices} preço(s) · ${c.costs} custo(s) · ${c.stock} estoque(s)`} />
      <StatCard label="Produtos sem mudança" value={c.unchanged} />
      <StatCard label="Linhas com erro" value={c.errorRows} tone={c.errorRows ? "danger" : undefined} hint={c.errorRows ? "ficam de fora" : undefined} />
      <StatCard label="Mudanças grandes" value={c.big} tone={c.big ? "warning" : undefined} hint={c.big ? "pedem confirmação" : `acima de 30% ou abaixo do custo`} />
    </div>}

    {rel.status === "validated" && !rel.expired && applicable > 0 && <Section title="Aplicar na loja" description="Tudo de uma vez: se algo mudou desde a prévia, nada é aplicado e a loja pede uma prévia nova.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <form action={applyCatalogAction} className="grid content-start gap-3"><input type="hidden" name="importId" value={rel.id} />
          {c!.errorRows > 0 && <p className="rounded-lg border border-ad-warning/30 bg-ad-warning-bg px-3 py-2 text-sm text-ad-warning">{c!.errorRows} linha(s) com erro ficam de fora (o produto inteiro). Corrija na planilha e envie de novo depois.</p>}
          {c!.big > 0 && <div className="rounded-lg border border-ad-danger/30 bg-ad-danger-bg/40 p-3 text-sm">
            <p className="font-medium text-ad-danger">Mudanças grandes — confira antes:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{rel.bigItems.map((b, i) => <li key={i}>{b}</li>)}
              {rel.hiddenBig > 0 && <li>{rel.hiddenBig} envolve(m) custo ou margem — visível só para quem vê custos.</li>}</ul>
            <label className="mt-2 flex min-h-10 items-center gap-2 font-medium"><input type="checkbox" name="confirmBig" required className="h-5 w-5" />{conferi(c!.big)}</label>
          </div>}
          <StepUpField stepUp={su} id="su-planilha" />
          <div><Button type="submit">Aplicar {applicable} produto(s)</Button></div>
        </form>
        <ImpactPanel action="catalog_import.apply" />
      </div>
    </Section>}
    {rel.status === "validated" && !rel.expired && applicable === 0 && <Alert kind="warn">Nada a aplicar: {c?.errorRows ? "as linhas com mudança têm erro. Corrija e envie de novo." : "a planilha é igual ao que já está na loja."}</Alert>}
    {rel.status === "validated" && rel.expired && <Alert kind="warn">Esta prévia tem mais de 24 horas e não pode mais ser aplicada. <Link href="/admin/produtos/planilha" className="ui-link">Envie a planilha de novo</Link>.</Alert>}

    {rel.status === "applied" && <Section title="Desfazer esta planilha" description="Volta preço, custo, estoque e dados — menos o que alguém mudou depois.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <form action={rollbackCatalogAction} className="grid content-start gap-3"><input type="hidden" name="importId" value={rel.id} />
          <StepUpField stepUp={su} id="su-desfazer" />
          <div><Button type="submit" variant="danger">Desfazer esta planilha</Button></div>
        </form>
        <ImpactPanel action="catalog_import.rollback" />
      </div>
    </Section>}
    {rel.rollback && <Section title="Resultado do desfazer">
      {rel.rollback.skipped.length > 0 && <div className="mb-3 rounded-lg border border-ad-warning/30 bg-ad-warning-bg px-3 py-2 text-sm text-ad-warning">
        <p className="font-medium">Ficou como está (mudou depois da planilha):</p><ul className="mt-1 list-disc pl-5">{rel.rollback.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
      <p className="text-sm text-ad-ink-2">Voltou: {rel.rollback.done.length ? rel.rollback.done.join(" · ") : "nada"}.</p>
    </Section>}

    <Section title="Linhas da planilha" description="A linha é a mesma do Excel (o cabeçalho é a linha 1).">
      <FilterTabs current={filter} items={[
        { label: "Mudanças e erros", href: base, value: "", count: rel.rows.filter((r) => r.kind !== "igual").length },
        { label: "Com mudança", href: `${base}?ver=mudancas`, value: "mudancas", count: rel.rows.filter((r) => r.kind === "novo" || r.kind === "muda").length },
        { label: "Com erro", href: `${base}?ver=erros`, value: "erros", count: rel.rows.filter((r) => r.kind === "erro").length },
        { label: "Sem mudança", href: `${base}?ver=iguais`, value: "iguais", count: rel.rows.filter((r) => r.kind === "igual").length },
        { label: "Todas", href: `${base}?ver=todas`, value: "todas", count: rel.rows.length },
      ]} />
      {rows.length === 0 && <p className="text-sm text-ad-muted">Nenhuma linha neste filtro.</p>}
      <ol className="grid gap-2">
        {rows.map((r) => (<li key={r.line} className={cn("rounded-lg border p-3 text-sm", r.kind === "erro" ? "border-ad-danger/30 bg-ad-danger-bg/30" : r.big ? "border-ad-warning/40" : "border-ad-line")}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-xs text-ad-muted">Linha {r.line}</span>
            <span className="font-mono text-xs font-semibold break-all">{r.productId && r.kind !== "erro" ? <Link href={`/admin/produtos/${r.productId}`} className="ui-link">{r.sku || "—"}</Link> : r.sku || "—"}</span>
            {r.packQty && <span className="text-xs text-ad-muted">pacote de {r.packQty}</span>}
            <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Badge>
            {r.big && <Badge tone="warning">mudança grande</Badge>}
          </div>
          {r.changes.length > 0 && <ul className="mt-2 grid gap-1">{r.changes.map((ch, i) => (
            <li key={i} className={cn("flex flex-wrap gap-x-1.5", ch.big && "font-medium text-ad-warning")}><span className="text-ad-muted">{ch.label}:</span>
              {ch.before != null && <><span className="line-through decoration-ad-muted/60">{ch.before}</span><span aria-label="passa para">→</span></>}<span>{ch.after}</span></li>))}</ul>}
          {r.errors.length > 0 && <ul className="mt-2 grid gap-1 text-ad-danger">{r.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
          {r.warnings.length > 0 && <ul className="mt-2 grid gap-1 text-ad-warning">{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
        </li>))}
      </ol>
    </Section>
  </div>);
}
