import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listCasesForAdmin, portfolioUsage } from "@/modules/portfolio/portfolio.service";
import { Badge, Button, ButtonLink, Card, DataTable, EmptyState, FilterTabs, PageHeader, TBody, TD, TH, THead, TR } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { PortfolioThumbs } from "@/components/admin/portfolio-media";
import { listKinds } from "@/modules/portfolio/portfolio-kinds.service";
import { moveCaseAction, unpublishCaseAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Trabalhos" };

/** "23 MB", "1 GB", "1,4 GB" */
const size = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`
  : `${(n / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: n < 10 * 1024 ** 2 ? 1 : 0 })} MB`);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * TRABALHOS (portfólio) — lista. docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §5.1. A ordem aqui é a ordem da loja; ↑ ↓ por botão
 * (nada depende de arrastar ou de passar o mouse). Só `portfolio.write` (Administrador — D-1). Filtros: situação (`?ver=`) e tipo de
 * serviço (`?tipo=`, os mesmos endereços da loja — §12); a ordem só muda sem filtro.
 */
export default async function PortfolioListPage({ searchParams }: { searchParams: Promise<{ ver?: string; tipo?: string; msg?: string; erro?: string }> }) {
  const user = await requireCurrentUser();
  const header = (actions?: React.ReactNode) => <PageHeader title="Trabalhos" breadcrumbs={[{ label: "Loja e empresa" }, { label: "Trabalhos" }]} actions={actions}
    description="Serviços feitos, com fotos e vídeos de antes e depois. Os publicados aparecem na página de Manutenção e no início da loja." />;
  if (!hasPermission(user, "portfolio.write")) return (<div>{header()}<EmptyState title="Sem permissão" description="A tela Trabalhos é só da Administração." /></div>);
  const sp = await searchParams;
  const filter = sp.ver === "publicados" ? "published" : sp.ver === "rascunhos" ? "draft" : "all";
  const [all, usage] = await Promise.all([listCasesForAdmin(user, "all"), portfolioUsage(user)]);
  const kinds = await listKinds();
  const kind = kinds.find((k) => k.code === sp.tipo)?.code ?? null;
  const filtered = Boolean(sp.ver || kind);
  const rows = all.filter((c) => (filter === "all" || c.status === filter) && (!kind || c.kind === kind));
  const href = (q: { ver?: string; tipo?: string }) => { const p = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1])).toString(); return `/admin/trabalhos${p ? `?${p}` : ""}`; };
  const kindsInUse = kinds.filter((k) => all.some((c) => c.kind === k.code));
  const published = all.filter((c) => c.status === "published").length;
  const pct = Math.min(100, Math.round((usage.usedBytes / usage.maxBytes) * 100));
  const order = (c: (typeof rows)[number], i: number) => (
    <div className="flex gap-1.5">
      {(["up", "down"] as const).map((d) => (
        <form key={d} action={moveCaseAction}>
          <input type="hidden" name="$id" value={c.id} /><input type="hidden" name="dir" value={d} />{sp.ver && <input type="hidden" name="$filtro" value={sp.ver} />}
          <Button type="submit" variant="secondary" size="sm" className="h-11 w-11 p-0 md:h-9 md:w-9" disabled={d === "up" ? i === 0 : i === rows.length - 1}
            aria-label={`${d === "up" ? "Subir" : "Descer"} ${c.panelType} na ordem da loja`}>
            {d === "up" ? <ArrowUp className="h-4 w-4" aria-hidden /> : <ArrowDown className="h-4 w-4" aria-hidden />}
          </Button>
        </form>))}
    </div>);

  return (<div>
    {header(<div className="flex flex-wrap gap-2"><ButtonLink href="/admin/trabalhos/tipos" variant="secondary">Tipos de serviço</ButtonLink>
      <ButtonLink href="/admin/trabalhos/novo" variant="primary">Cadastrar trabalho</ButtonLink></div>)}
    <PageFeedback sp={sp} />
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ad-muted">
      <span>Espaço usado: <strong className="text-ad-ink tabular-nums">{size(usage.usedBytes)}</strong> de {size(usage.maxBytes)}</span>
      <span aria-hidden className="h-1.5 w-32 overflow-hidden rounded-full bg-ad-subtle"><span className={`block h-full rounded-full ${pct >= 90 ? "bg-ad-danger" : "bg-ad-focus"}`} style={{ width: `${pct}%` }} /></span>
    </div>
    <FilterTabs current={sp.ver ?? ""} items={[{ label: "Todos", value: "", href: href({ tipo: sp.tipo }), count: all.length },
      { label: "Publicados", value: "publicados", href: href({ ver: "publicados", tipo: sp.tipo }), count: published },
      { label: "Rascunhos", value: "rascunhos", href: href({ ver: "rascunhos", tipo: sp.tipo }), count: all.length - published }]} />
    {kindsInUse.length > 1 && <FilterTabs label="Filtrar por tipo de serviço" current={kind ?? ""} items={[{ label: "Todos os tipos", value: "", href: href({ ver: sp.ver }), count: all.length },
      ...kindsInUse.map((k) => ({ label: k.name, value: k.code, href: href({ ver: sp.ver, tipo: k.code }), count: all.filter((c) => c.kind === k.code).length }))]} />}
    {rows.length === 0
      ? <EmptyState title={all.length === 0 ? "Nenhum trabalho cadastrado ainda" : "Nada neste filtro"}
          description={all.length === 0 ? "Cadastre o primeiro com fotos de antes e depois. Ele só vai para a loja quando você publicar." : "Troque o filtro acima para ver os outros."}
          action={all.length === 0 ? <ButtonLink href="/admin/trabalhos/novo" variant="primary">Cadastrar trabalho</ButtonLink> : undefined} />
      : <Card className="p-0 md:p-4">
          <DataTable caption="Trabalhos, na ordem em que aparecem na loja">
            <THead><TH>Antes | Depois</TH><TH>Trabalho</TH><TH>Tipo</TH><TH>Situação</TH>{filtered ? null : <TH>Ordem</TH>}<TH className="text-right">Ações</TH></THead>
            <TBody>{rows.map((c, i) => (
              <TR key={c.id}>
                <TD m="wide"><Link href={`/admin/trabalhos/${c.id}`} aria-label={`Editar ${c.panelType}`}><PortfolioThumbs cover={c.cover} /></Link></TD>
                <TD m="title"><Link href={`/admin/trabalhos/${c.id}`} className="ui-link font-semibold">{c.panelType}</Link>
                  <span className="block text-ad-muted">{c.problem.length > 70 ? `${c.problem.slice(0, 70)}…` : c.problem}</span>
                  <span className="block text-xs text-ad-muted">{count(c.photos, "foto", "fotos")}{c.videos ? `, ${count(c.videos, "vídeo", "vídeos")}` : ""}</span></TD>
                <TD label="Tipo">{c.kindName}</TD>
                <TD m="badge">{c.status === "published" ? <Badge tone="success">Publicado</Badge> : <Badge>Rascunho</Badge>}</TD>
                {filtered ? null : <TD label="Ordem na loja">{order(c, i)}</TD>}
                <TD m="wide" className="md:text-right">
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <ButtonLink href={`/admin/trabalhos/${c.id}`} variant="secondary" size="sm" className="min-h-11 flex-1 md:min-h-9 md:flex-none">Editar</ButtonLink>
                    {c.status === "published" && <form action={unpublishCaseAction} className="flex flex-1 md:flex-none">
                      <input type="hidden" name="$id" value={c.id} /><input type="hidden" name="$from" value="lista" />
                      <Button type="submit" variant="secondary" size="sm" className="min-h-11 w-full md:min-h-9">Tirar do ar</Button></form>}
                  </div>
                </TD>
              </TR>))}
            </TBody>
          </DataTable>
        </Card>}
    {rows.length > 0 && <p className="mt-3 text-xs text-ad-muted">{filtered ? "Para mudar a ordem da loja, tire os filtros (Todos e Todos os tipos)." : "A ordem da lista é a ordem em que aparecem na loja."}</p>}
  </div>);
}
