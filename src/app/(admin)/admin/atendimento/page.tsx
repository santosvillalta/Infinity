import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { listSupportQueue, supportQueueSummary } from "@/modules/support/support.service";
import { waitLabel } from "@/modules/support/priority";
import { SUPPORT_CATEGORIES, SUPPORT_LEVEL_UI, SUPPORT_STATUS_ADMIN } from "@config/support";
import { PageHeader, FilterTabs, EmptyState, Badge, Select, Input, Button, ButtonLink, StatCard } from "@/components/admin/ui";
import { hasPermission } from "@/modules/auth/rbac";
import { PageFeedback } from "@/components/admin/page-feedback";
import { AutoRefresh } from "@/components/auto-refresh";

export const dynamic = "force-dynamic";
export const metadata = { title: "Conversas" };

const fmt = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

/**
 * Fila do ATENDIMENTO (26A.2) — uma FILA DE CONVERSAS que precisam de resposta. Cada linha responde: quem, sobre o quê,
 * há quanto tempo a equipe deve resposta, qual a prioridade e POR QUÊ, quem é responsável. "Precisa responder" é o centro
 * e vem ordenada pelo motor (prioridade efetiva → espera → número). Filtros por allowlist (Zod no serviço); paginação.
 * Responder aqui NÃO altera pedido, pagamento ou devolução.
 */
export default async function SupportQueue({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const now = new Date();
  const [r, sum] = await Promise.all([listSupportQueue(user, sp, now), supportQueueSummary(now)]);
  const f = r.filter;
  const keep = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams(); const all = { origem: f.origem, vinculo: f.vinculo, status: f.status, categoria: f.categoria, resp: f.resp, pedido: f.pedido, periodo: f.periodo, ...over };
    for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
    return `/admin/atendimento?${q.toString()}`;
  };
  const tabs = [{ v: "waiting_staff", l: "Precisa responder" }, { v: "waiting_customer", l: "Aguardando cliente" }, { v: "resolved", l: "Resolvidos" }, { v: "todos", l: "Todos" }];
  const filtered = !!(f.categoria || f.resp || f.pedido || f.periodo);
  const store = f.origem === "loja";
  // "Falar com o cliente": conversas abertas pelos clientes × iniciadas pela loja — nunca misturadas (pedido do dono, 12/10)
  const origins = [{ v: "clientes", l: "Abertos pelos clientes", d: "conversas que os clientes começaram" }, { v: "loja", l: "Iniciados pela loja", d: "“Falar com o cliente” em pedidos, orçamentos e pós-venda" }] as const;
  // parte 2: a pós-venda (a conversa da solicitação cobre também a devolução dela)
  const links = [{ v: undefined, l: "Todos os vínculos" }, { v: "pedidos", l: "Pedidos" }, { v: "orcamentos", l: "Orçamentos" }, { v: "pos-venda", l: "Cancelamentos e devoluções" }] as const;
  return (<div>
    <PageHeader title="Conversas" description="Conversas com clientes. Responder aqui não altera pedido, pagamento ou devolução — para isso, use as telas próprias (links em cada conversa)."
      actions={hasPermission(user, "customers.write") && <ButtonLink href="/admin/atendimento/codigos" variant="secondary" size="sm">Liberar códigos de um e-mail</ButtonLink>}
      meta={<AutoRefresh stopWhenIdle marker={`${sum.waiting}:${r.items.reduce((m, i) => Math.max(m, i.lastMessageAt.getTime()), 0)}`} message="Fila atualizada — há mensagem nova" className="text-ad-info" />} />
    <PageFeedback sp={sp} />
    <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StatCard label="Precisam de resposta" value={sum.waiting} hint="clientes aguardando a equipe" href="/admin/atendimento?status=waiting_staff" tone={sum.waiting ? "warning" : undefined} />
      <StatCard label="Prioridade urgente" value={sum.urgent} hint="tipo, assunto e tempo de espera" tone={sum.urgent ? "danger" : undefined} />
      <StatCard label="Prioridade alta" value={sum.high} hint="calculada ou elevada pela equipe" tone={sum.high ? "warning" : undefined} />
    </div>
    <nav aria-label="Quem começou a conversa" className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="abas-origem">{origins.map((o) => { const on = f.origem === o.v;
      return (<Link key={o.v} href={keep({ origem: o.v, vinculo: undefined, page: undefined })} aria-current={on ? "page" : undefined}
        className={`flex min-h-14 items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm transition-colors ${on ? "border-ad-ink bg-ad-raised font-semibold shadow-sm" : "border-ad-line bg-ad-subtle text-ad-muted hover:border-ad-line-strong hover:text-ad-ink"}`}>
        <span className="min-w-0"><span className="block">{o.l}</span><span className="block text-xs font-normal text-ad-muted">{o.d}</span></span>
        {r.originWaiting[o.v] > 0 && <Badge tone="warning">{`${r.originWaiting[o.v]} aguardando a equipe`}</Badge>}</Link>); })}</nav>
    {store && <nav aria-label="Vínculo" className="mb-3 flex flex-wrap gap-2" data-testid="filtro-vinculo">{links.map((x) => { const on = f.vinculo === x.v;
      return <Link key={x.l} href={keep({ vinculo: x.v, page: undefined })} aria-current={on ? "page" : undefined}
        className={`inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm sm:min-h-8 ${on ? "border-ad-ink bg-ad-raised font-medium" : "border-ad-line text-ad-muted hover:text-ad-ink"}`}>{x.l}</Link>; })}</nav>}
    <FilterTabs current={f.status === "abertos" ? "todos" : f.status} items={tabs.map((t) => ({ label: t.l, value: t.v, href: keep({ status: t.v, page: undefined }),
      count: t.v === "todos" ? undefined : r.counts[t.v as keyof typeof r.counts] ?? 0 }))} />

    <details className="mb-4 rounded-xl border border-ad-line bg-ad-raised" open={filtered}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 text-sm font-medium">Filtros{filtered && <Badge tone="info">ativos</Badge>}</summary>
      <form method="get" action="/admin/atendimento" className="grid grid-cols-1 gap-3 border-t border-ad-line p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <input type="hidden" name="status" value={f.status} /><input type="hidden" name="origem" value={f.origem} />{f.vinculo && <input type="hidden" name="vinculo" value={f.vinculo} />}
        <label className="grid gap-1 text-sm"><span className="text-ad-muted">Assunto</span>
          <Select name="categoria" defaultValue={f.categoria ?? ""}><option value="">Todos</option>{SUPPORT_CATEGORIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</Select></label>
        <label className="grid gap-1 text-sm"><span className="text-ad-muted">Responsável</span>
          <Select name="resp" defaultValue={f.resp ?? ""}><option value="">Qualquer</option><option value="me">Comigo</option><option value="none">Sem responsável</option></Select></label>
        <label className="grid gap-1 text-sm"><span className="text-ad-muted">Nº do pedido</span>
          <Input name="pedido" inputMode="numeric" pattern="\d*" defaultValue={f.pedido ?? ""} placeholder="ex.: 108" /></label>
        <label className="grid gap-1 text-sm"><span className="text-ad-muted">Última mensagem</span>
          <Select name="periodo" defaultValue={f.periodo ?? ""}><option value="">Qualquer data</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option></Select></label>
        <div className="flex gap-2"><Button type="submit" size="sm">Filtrar</Button>
          <Link href={`/admin/atendimento?origem=${f.origem}&status=${f.status}`} className="inline-flex min-h-10 items-center px-2 text-sm text-ad-muted underline sm:min-h-8">Limpar</Link></div>
      </form>
    </details>

    {r.items.length === 0 ? <EmptyState title={f.status === "waiting_staff" ? "Ninguém esperando resposta" : "Nenhuma conversa nesta visão"}
      description={store ? "Conversas que a equipe começa com “Falar com o cliente” (no pedido ou no orçamento) aparecem aqui — e voltam para “Precisa responder” quando o cliente responde."
        : f.status === "waiting_staff" ? "Quando um cliente escrever pela conta, a conversa aparece aqui, já na ordem de prioridade." : "Troque a visão ou limpe os filtros."} />
      : <ol className="grid gap-2" aria-label="Conversas">{r.items.map((i) => { const P = SUPPORT_LEVEL_UI[i.priority.level]; const st = SUPPORT_STATUS_ADMIN[i.status];
        const elevated = i.priority.level !== "normal";
        // borda lateral = prioridade (só quem aguarda a equipe); o selo "Prioridade …" diz o mesmo em texto
        const edge = i.status === "waiting_staff" && P.tone !== "neutral" ? `var(--ad-${P.tone})` : undefined;
        return (<li key={i.id} style={edge ? { borderLeft: `4px solid ${edge}` } : undefined} className="relative rounded-xl border border-ad-line bg-ad-raised p-4 shadow-[var(--ad-shadow)] transition-colors focus-within:border-ad-ink hover:border-ad-line-strong">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                {i.status === "waiting_staff" ? <Badge tone={P.tone} title={i.priority.reasons.join(" · ") || undefined}>{`Prioridade ${P.label.toLowerCase()}`}</Badge> : <Badge tone={st.tone}>{st.label}</Badge>}
                {i.fromStore ? null : i.intentLabel ? <Badge>{i.intentLabel}</Badge> : <span className="text-xs text-ad-muted">Tipo não informado</span>}
                {i.unread && <Badge tone="info">Nova mensagem</Badge>}
                {i.fromStore && <Badge>Iniciado pela loja</Badge>}
              </div>
              {/* vínculo em destaque, com link para a tela de origem (acima do link da conversa) */}
              {i.link && <Link href={i.link.href} className="relative z-10 mb-1 inline-flex min-h-9 items-center rounded-md border border-ad-line-strong bg-ad-subtle px-2.5 text-sm font-semibold hover:underline" data-testid="vinculo">{i.link.label}</Link>}
              <h2 className="text-[15px] font-semibold leading-snug">
                <Link href={`/admin/atendimento/${i.number}`} className="break-words after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none">#{i.number} · {i.subject}</Link>
              </h2>
              <p className="mt-0.5 text-sm text-ad-muted">{i.customerName || "Cliente"} · {i.assignee ? `com ${i.assignee.name}` : "sem responsável"}</p>
            </div>
            <div className="shrink-0 text-right text-sm">
              {i.waitingSince ? <><p className="font-semibold tabular-nums">{waitLabel(now.getTime() - i.waitingSince.getTime())}</p><p className="text-xs text-ad-muted">aguardando a equipe</p></>
                : <p className="text-xs text-ad-muted">última mensagem<br />{fmt(i.lastMessageAt)}</p>}
            </div>
          </div>
          {i.last && <p className="mt-2 line-clamp-2 break-words text-sm text-ad-ink-2"><span className="font-medium">{i.last.from}:</span> {i.last.text}</p>}
          {i.status === "waiting_staff" && elevated && i.priority.reasons.length > 0 && <p className="mt-2 text-xs text-ad-muted"><span className="font-medium">Por quê:</span> {i.priority.reasons.join(" · ")}</p>}
        </li>); })}</ol>}
    {r.pages > 1 && <nav aria-label="Páginas" className="mt-4 flex flex-wrap items-center gap-3 text-sm">{r.page > 1 && <Link className="underline" href={keep({ page: String(r.page - 1) })}>Anterior</Link>}
      <span className="text-ad-muted">Página {r.page} de {r.pages}</span>{r.page < r.pages && <Link className="underline" href={keep({ page: String(r.page + 1) })}>Próxima</Link>}</nav>}
  </div>);
}
