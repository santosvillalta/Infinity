import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { requireCurrentUser } from "@/lib/auth";
import { listQuotes, quoteCounters } from "@/modules/quotes/quotes.service";
import { formatBRL } from "@/lib/money";
import { quoteStatusLabels } from "@config/labels";
import { PageHeader, StatCard, FilterTabs, Input, Button, Badge, StatusBadge, EmptyState, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { LABEL } from "./labels";

const day = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * Orçamentos (26A.3c — visual): cards do que precisa de ação (novos, aceitos para converter), abas por situação,
 * tabela que vira cartão no celular, validade com aviso. Mesma consulta/filtros (Zod no serviço) de antes.
 */
export default async function QuotesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const [{ items, total, page, pageSize }, counters] = await Promise.all([listQuotes(user, { q: sp.q, status: sp.status, page: sp.page }), quoteCounters(user)]);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const n = (s: keyof typeof counters) => counters[s] ?? 0;
  const all = Object.values(counters).reduce((a, b) => a + (b ?? 0), 0);
  const q = sp.q ? `&q=${encodeURIComponent(sp.q)}` : "";
  const now = Date.now();
  const pageHref = (p: number) => `/admin/orcamentos?${sp.status ? `status=${sp.status}&` : ""}page=${p}${q}`;

  return (<div>
    <PageHeader title="Orçamentos" description="Pedidos de orçamento de produtos e de manutenção. Defina os preços, envie ao cliente e converta em pedido quando ele aceitar." />
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard accent="var(--ad-warning)" label="Novos" value={n("new_")} hint="aguardando a primeira análise" href="/admin/orcamentos?status=new_" tone={n("new_") ? "warning" : undefined} />
      <StatCard accent="var(--ad-info)" label="Em análise" value={n("in_progress")} hint="preços sendo definidos" href="/admin/orcamentos?status=in_progress" />
      <StatCard accent="var(--ad-c-orders)" label="Enviados" value={n("sent")} hint="aguardando resposta do cliente" href="/admin/orcamentos?status=sent" />
      <StatCard accent="var(--ad-success)" label="Aceitos" value={n("accepted")} hint={n("accepted") ? "prontos para virar pedido" : "nenhum para converter"} href="/admin/orcamentos?status=accepted" tone={n("accepted") ? "success" : undefined} />
    </div>

    <div className="flex flex-wrap items-start justify-between gap-3">
      <FilterTabs current={sp.status ?? ""} items={[{ label: "Todos", value: "", href: `/admin/orcamentos?${q.slice(1)}`, count: all },
        ...Object.entries(LABEL).map(([s, l]) => ({ label: l, value: s, href: `/admin/orcamentos?status=${s}${q}`, count: counters[s as keyof typeof counters] ?? 0 }))]} />
      <form className="mb-4 flex w-full gap-2 sm:w-auto" role="search">{sp.status && <input type="hidden" name="status" value={sp.status} />}
        <Input name="q" defaultValue={sp.q} placeholder="Número, nome, e-mail ou empresa" aria-label="Buscar orçamento" className="sm:w-72" /><Button type="submit" variant="secondary">Buscar</Button></form>
    </div>

    {items.length === 0 ? <EmptyState title="Nenhum orçamento" description={sp.status || sp.q ? "Nada nesta visão — troque a aba ou a busca." : "Quando um cliente pedir orçamento pela loja, ele aparece aqui."} />
      : <div className="rounded-xl border border-ad-line bg-ad-raised px-4 shadow-[var(--ad-shadow)] max-md:border-0 max-md:bg-transparent max-md:px-0 max-md:shadow-none">
        <DataTable caption="Orçamentos"><THead><TH>Nº</TH><TH>Cliente</TH><TH>Itens</TH><TH>Total</TH><TH>Validade</TH><TH>Situação</TH></THead>
          <TBody>{items.map((it) => {
            const soon = it.validUntil && it.status === "sent" ? it.validUntil.getTime() - now : null;
            return (<TR key={it.id}>
              <TD label="Nº"><Link href={`/admin/orcamentos/${it.id}`} className="ui-link">#{it.number}</Link>
                <span className="block text-xs text-ad-muted">{day(it.createdAt)}</span></TD>
              <TD label="Cliente"><span className="block font-medium">{it.name}</span>{it.company && <span className="block text-xs text-ad-muted">{it.company}</span>}<span className="block break-all text-xs text-ad-muted">{it.email}</span></TD>
              <TD label="Itens"><span className="inline-flex flex-wrap items-center gap-1.5">{it.kind === "maintenance" ? <Badge tone="info">manutenção</Badge> : <span className="tabular-nums">{plural(it.itemCount, "item", "itens")}</span>}
                {it.pendingItems > 0 && <Badge tone="warning">{`${it.pendingItems} sem preço`}</Badge>}</span></TD>
              <TD label="Total"><span className="font-semibold tabular-nums">{it.totalCents != null ? formatBRL(it.totalCents) : "—"}</span></TD>
              <TD label="Validade">{it.validUntil ? <span className={soon != null && soon < 0 ? "text-ad-danger" : soon != null && soon < 2 * 86_400_000 ? "text-ad-warning" : undefined}>
                {day(it.validUntil)}{soon != null && soon < 0 ? " · vencido" : soon != null && soon < 2 * 86_400_000 ? " · vence logo" : ""}</span> : <span className="text-ad-muted">—</span>}</TD>
              <TD label="Situação"><span className="inline-flex flex-wrap items-center gap-1.5"><StatusBadge value={it.status} dict={quoteStatusLabels} />
                {it.convertedOrder && <Link href={`/admin/pedidos/${it.convertedOrder.id}`} className="ui-link text-xs">pedido #{it.convertedOrder.number}</Link>}</span></TD>
            </TR>); })}</TBody></DataTable></div>}

    {pages > 1 && <nav aria-label="Páginas" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
      {page > 1 && <Link className="ui-link" href={pageHref(page - 1)}>Anterior</Link>}
      <span className="text-ad-muted">Página {page} de {pages}</span>
      {page < pages && <Link className="ui-link" href={pageHref(page + 1)}>Próxima</Link>}</nav>}
  </div>);
}
