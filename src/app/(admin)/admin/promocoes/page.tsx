import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { CalendarDays, Lightbulb, Plus, Tag } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listPromotionsCentral, type PromotionListItem } from "@/modules/promotions/promotions.service";
import { promotionsSummary } from "@/modules/promotions/promotion-performance";
import { getSuggestions, SUGGESTION_LABEL, type Suggestion } from "@/modules/promotions/suggestions";
import { listCalendar } from "@/modules/promotions/calendar";
import { CALENDAR_KIND_LABEL, PROMOTION_STATUS, type PromotionStatus } from "@config/promotions";
import { PageHeader, FilterTabs, StatCard, Section, Badge, ButtonLink, EmptyState, Input, Select, Button, FieldLabel } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { OpsAction } from "@/components/admin/ops-action";
import { createEventAction, deactivateEventAction } from "./actions";
import { brl, discountLabel, fmtDateTime, fmtDay, pct } from "./format";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Central de promoções" };

const TABS = [{ v: "visao", l: "Visão rápida" }, { v: "promocoes", l: "Promoções" }, { v: "calendario", l: "Calendário" }, { v: "sugestoes", l: "Sugestões" }] as const;
type Tab = (typeof TABS)[number]["v"];
const RISK_TONE = { baixo: "success", médio: "warning", alto: "danger" } as const;
const PHASE = { preparar: { label: "Hora de preparar", tone: "warning" as const }, em_andamento: { label: "Em andamento", tone: "success" as const }, futuro: { label: "Futuro", tone: "neutral" as const } };

function PromoCard({ p }: { p: PromotionListItem }) {
  const S = PROMOTION_STATUS[p.status];
  const scope = p.scope === "all" ? "Loja inteira" : p.scope === "category" ? `Categoria ${p.categoryName ?? ""}` : p.products.length === 1 ? p.products[0].name : `${p.products.length} produtos`;
  return (<li className="relative rounded-xl border border-ad-line bg-ad-raised p-4 shadow-[var(--ad-shadow)] transition-colors focus-within:border-ad-ink hover:border-ad-line-strong">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="mb-1 flex flex-wrap items-center gap-1.5"><Badge tone={S.tone}>{S.label}</Badge>{p.origin === "suggestion" && p.suggestionType && <Badge tone="info">{SUGGESTION_LABEL[p.suggestionType as keyof typeof SUGGESTION_LABEL] ?? "Sugestão"}</Badge>}</p>
        <h3 className="font-semibold"><Link href={`/admin/promocoes/${p.id}`} className="break-words after:absolute after:inset-0 after:rounded-xl">{p.name}</Link></h3>
        <p className="text-sm text-ad-muted">{discountLabel(p.type, p.value)} · {scope}</p>
      </div>
      <div className="text-right text-sm"><p className="tabular-nums">{fmtDateTime(p.startsAt)}</p><p className="text-xs text-ad-muted">até {fmtDateTime(p.endsAt)}</p></div>
    </div>
    {p.influenced.units > 0 && <p className="mt-2 text-xs text-ad-muted">{p.influenced.units} un. vendidas com a promoção · {plural(p.influenced.orders, "pedido", "pedidos")}</p>}
  </li>);
}

function SuggestionCard({ s, canCost }: { s: Suggestion; canCost: boolean }) {
  return (<li className="grid gap-3 rounded-xl border border-ad-line bg-ad-raised p-4 shadow-[var(--ad-shadow)]">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><p className="mb-1 flex flex-wrap gap-1.5"><Badge tone="info">{SUGGESTION_LABEL[s.type]}</Badge><Badge tone={RISK_TONE[s.risk.level]}>{`Risco ${s.risk.level}`}</Badge></p>
        <h3 className="break-words font-semibold">{s.title}</h3></div>
      {s.discount && <p className="text-right"><span className="text-2xl font-semibold tabular-nums text-ad-info">{s.discount.value}%</span><span className="block text-xs text-ad-muted">desconto sugerido{canCost && s.discount.maxSafePercent != null ? ` · limite seguro ${s.discount.maxSafePercent}%` : ""}</span></p>}
    </div>
    <p className="text-sm"><span className="font-medium">Por quê:</span> {s.reason}</p>
    {s.evidence.length > 0 && <ul className="flex flex-wrap gap-1.5 text-xs">{s.evidence.map((e) => <li key={e} className="rounded-full bg-ad-subtle px-2 py-0.5 text-ad-ink-2">{e}</li>)}</ul>}
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-xs text-ad-muted">Produtos</dt><dd className="break-words">{s.category ? `Categoria ${s.category.name}` : s.products.slice(0, 3).map((p) => p.name).join(", ")}{!s.category && s.products.length > 3 ? ` e mais ${s.products.length - 3}` : ""}</dd></div>
      {s.period.days > 0 && <div><dt className="text-xs text-ad-muted">Período sugerido</dt><dd>{fmtDay(s.period.start)} a {fmtDay(s.period.end)} ({plural(s.period.days, "dia", "dias")})</dd></div>}
      <div className="sm:col-span-2"><dt className="text-xs text-ad-muted">Impacto estimado</dt><dd className="text-ad-ink-2">{s.impact.note}</dd></div>
      <div className="sm:col-span-2"><dt className="text-xs text-ad-muted">Risco comercial</dt><dd>{s.risk.reason}</dd></div>
    </dl>
    {s.notes.length > 0 && <ul className="grid gap-0.5 text-xs text-ad-muted">{s.notes.map((n) => <li key={n}>• {n}</li>)}</ul>}
    <div className="flex flex-wrap gap-2"><ButtonLink href={s.cta.href} size="sm">{s.cta.label}</ButtonLink>
      {s.products[0] && <ButtonLink href={`/admin/produtos/${s.products[0].id}`} size="sm" variant="ghost">Revisar produto</ButtonLink>}</div>
    <p className="text-[11px] text-ad-muted">Sugestão calculada pelos números da loja. Nada é aplicado sem você revisar a prévia e confirmar.</p>
  </li>);
}

/**
 * CENTRAL DE PROMOÇÕES (26A.4). Resumo, promoções, calendário comercial e sugestões explicáveis. Sugestão ≠ aplicação:
 * todo CTA leva ao assistente pré-preenchido (prévia do servidor + confirmação). Visões por permissão.
 */
export default async function PromotionsCentral({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const tab: Tab = (TABS.find((t) => t.v === sp.aba)?.v ?? "visao");
  const filtro = (["draft", "scheduled", "active", "paused", "ended"] as const).find((s) => s === sp.situacao);
  const now = new Date();
  const canWrite = hasPermission(user, "products.write"); const canCost = hasPermission(user, "costs.read");
  const [promos, summary, calendar, sug] = await Promise.all([
    listPromotionsCentral(user, now), promotionsSummary(user, { from: new Date(now.getTime() - 30 * 86_400_000), to: now }), listCalendar(user, now),
    canWrite && (tab === "visao" || tab === "sugestoes") ? getSuggestions(user, { now }) : Promise.resolve(null),
  ]);
  const count = (s: PromotionStatus) => promos.filter((p) => p.status === s).length;

  return (<div>
    <PageHeader title="Central de promoções" description="Crie, acompanhe e decida promoções com o impacto à vista. O preço regular nunca muda; nada é aplicado sem confirmação."
      actions={canWrite ? <ButtonLink href="/admin/promocoes/nova"><Plus className="h-4 w-4" aria-hidden />Nova promoção</ButtonLink> : undefined} />
    <PageFeedback sp={sp} />
    <section aria-label="Resumo" className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
      <StatCard accent="var(--ad-success)" label="Ativas agora" value={count("active")} href="/admin/promocoes?aba=promocoes&situacao=active" tone={count("active") ? "success" : undefined} />
      <StatCard accent="var(--ad-info)" label="Agendadas" value={count("scheduled")} href="/admin/promocoes?aba=promocoes&situacao=scheduled" tone={count("scheduled") ? "info" : undefined} />
      <StatCard accent="var(--ad-muted)" label="Rascunhos" value={count("draft")} href="/admin/promocoes?aba=promocoes&situacao=draft" />
      <StatCard accent="var(--ad-line-strong)" label="Encerradas" value={count("ended")} href="/admin/promocoes?aba=promocoes&situacao=ended" />
      <StatCard accent="var(--ad-c-revenue)" label="Receita com promoção (30 dias)" value={summary.visibility.canFin ? brl(summary.revenueCents) : "—"} hint={summary.visibility.canFin ? `desconto concedido ${brl(summary.discountCents)}` : "exige acesso ao financeiro"} />
      <StatCard accent="var(--ad-c-orders)" label="Unidades com promoção" value={summary.units} hint={`${plural(summary.orders, "pedido", "pedidos")} · 30 dias`} />
      <StatCard accent="var(--ad-c-profit)" label="Margem bruta das vendas com promoção" value={canCost ? pct(summary.grossMarginRatio) : "—"} hint={canCost ? "preço − custo (sem frete/taxas)" : "exige acesso a custos"}
        tone={canCost && summary.grossMarginRatio != null ? (summary.grossMarginRatio < 0 ? "danger" : summary.grossMarginRatio < 0.15 ? "warning" : undefined) : undefined} />
      <StatCard accent="var(--ad-warning)" label="Pausadas" value={count("paused")} href="/admin/promocoes?aba=promocoes&situacao=paused" tone={count("paused") ? "warning" : undefined} />
    </section>
    <FilterTabs current={tab} items={TABS.map((t) => ({ label: t.l, value: t.v, href: `/admin/promocoes?aba=${t.v}` }))} />

    {tab === "visao" && <div className="grid gap-5 lg:grid-cols-2">
      <Section title="Valendo agora" className="mt-0" actions={<ButtonLink href="/admin/promocoes?aba=promocoes" size="sm" variant="ghost">Ver todas</ButtonLink>}>
        {count("active") === 0 ? <EmptyState title="Nenhuma promoção ativa" description="Veja as sugestões ou crie uma promoção." action={canWrite ? <ButtonLink href="/admin/promocoes/nova" size="sm">Nova promoção</ButtonLink> : undefined} />
          : <ul className="grid gap-2">{promos.filter((p) => p.status === "active").slice(0, 5).map((p) => <PromoCard key={p.id} p={p} />)}</ul>}
      </Section>
      <Section title="Próximas datas comerciais" className="mt-0" actions={<ButtonLink href="/admin/promocoes?aba=calendario" size="sm" variant="ghost">Calendário</ButtonLink>}>
        <ul className="grid gap-2 text-sm">{calendar.slice(0, 5).map((e) => <li key={e.key} className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0"><CalendarDays className="mr-1 inline h-4 w-4 text-ad-muted" aria-hidden /><span className="font-medium">{e.name}</span> <span className="text-ad-muted">· {fmtDay(e.start)}{e.end !== e.start ? ` a ${fmtDay(e.end)}` : ""}</span></span>
          <Badge tone={PHASE[e.phase].tone}>{e.phase === "futuro" ? `em ${plural(e.daysToStart, "dia", "dias")}` : PHASE[e.phase].label}</Badge></li>)}</ul>
      </Section>
      {sug && <Section title="Sugestões em destaque" className="mt-0 lg:col-span-2" actions={<ButtonLink href="/admin/promocoes?aba=sugestoes" size="sm" variant="ghost">Todas as sugestões</ButtonLink>}>
        {sug.suggestions.length === 0 ? <EmptyState title="Sem sugestões no momento" description="Faltam dados de vendas/visitas para sugerir com segurança. Veja os motivos na aba Sugestões." />
          : <ul className="grid gap-3 lg:grid-cols-3">{sug.suggestions.slice(0, 3).map((s) => <SuggestionCard key={s.key} s={s} canCost={canCost} />)}</ul>}
      </Section>}
      {summary.topProducts.length > 0 && <Section title="Produtos com melhor resposta promocional (30 dias)" className="mt-0 lg:col-span-2">
        <ul className="grid gap-1 text-sm">{summary.topProducts.map((t) => <li key={t.id} className="flex justify-between gap-2"><Link className="ui-link" href={`/admin/produtos/${t.id}`}>{t.name}</Link><span className="tabular-nums">{t.units} un.</span></li>)}</ul>
      </Section>}
    </div>}

    {tab === "promocoes" && <>
      <nav aria-label="Filtrar por situação" className="mb-3 flex flex-wrap gap-2 text-sm">
        <Link href="/admin/promocoes?aba=promocoes" className={!filtro ? "font-bold" : "ui-link"}>Todas ({promos.length})</Link>
        {(Object.keys(PROMOTION_STATUS) as PromotionStatus[]).map((s) => <Link key={s} href={`/admin/promocoes?aba=promocoes&situacao=${s}`} className={filtro === s ? "font-bold" : "ui-link"}>{PROMOTION_STATUS[s].label} ({count(s)})</Link>)}
      </nav>
      {promos.filter((p) => !filtro || p.status === filtro).length === 0 ? <EmptyState title="Nenhuma promoção nesta visão" action={canWrite ? <ButtonLink href="/admin/promocoes/nova" size="sm">Nova promoção</ButtonLink> : undefined} />
        : <ul className="grid gap-2" aria-label="Promoções">{promos.filter((p) => !filtro || p.status === filtro).map((p) => <PromoCard key={p.id} p={p} />)}</ul>}
    </>}

    {tab === "calendario" && <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Section title="Calendário comercial" description="Datas sazonais, de marketplace (referência — confirme as datas oficiais) e do setor (hipóteses a ajustar), mais as suas. Só lembra: nenhuma data muda preço." className="mt-0">
        <ol className="grid gap-2" aria-label="Datas">{calendar.map((e) => (<li key={e.key} className="rounded-xl border border-ad-line p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><p className="font-medium">{e.name}</p>
              <p className="text-sm text-ad-muted">{fmtDay(e.start)}{e.end !== e.start ? ` a ${fmtDay(e.end)}` : ""} · preparar a partir de {fmtDay(e.prepStartsOn)} · {CALENDAR_KIND_LABEL[e.kind]}{e.source === "manual" ? " · sua data" : ""}</p>
              {e.note && <p className="mt-1 text-xs text-ad-muted">{e.note}</p>}</div>
            <Badge tone={PHASE[e.phase].tone}>{e.phase === "futuro" ? `em ${plural(e.daysToStart, "dia", "dias")}` : PHASE[e.phase].label}</Badge>
          </div>
          {canWrite && <div className="mt-2 flex flex-wrap gap-2"><ButtonLink href={`/admin/promocoes/nova?evento=${encodeURIComponent(e.key)}`} size="sm" variant="secondary"><Tag className="h-4 w-4" aria-hidden />Criar campanha para esta data</ButtonLink>
            {e.source === "manual" && e.id && <form action={deactivateEventAction}><input type="hidden" name="id" value={e.id} /><Button type="submit" size="sm" variant="ghost">Remover do calendário</Button></form>}</div>}
        </li>))}</ol>
      </Section>
      {canWrite && <OpsAction action={createEventAction} title="Adicionar data ao calendário" submitLabel="Adicionar data" defaultOpen actionKey="calendar.event">
        <FieldLabel label="Nome"><Input name="name" required minLength={2} maxLength={80} placeholder="Ex.: Feira de LED 2026" /></FieldLabel>
        <FieldLabel label="Tipo"><Select name="kind" defaultValue="internal"><option value="internal">{`Campanha ${brand.of}`}</option><option value="sector">Setor</option><option value="marketplace">Marketplace</option><option value="seasonal">Data sazonal</option></Select></FieldLabel>
        <div className="grid grid-cols-2 gap-2"><FieldLabel label="Início"><Input name="startsOn" type="date" required /></FieldLabel><FieldLabel label="Fim"><Input name="endsOn" type="date" required /></FieldLabel></div>
        <FieldLabel label="Preparar com (dias de antecedência)"><Input name="prepDays" type="number" min={0} max={90} defaultValue={14} inputMode="numeric" /></FieldLabel>
        <FieldLabel label="Observações (opcional)"><Input name="notes" maxLength={500} /></FieldLabel>
      </OpsAction>}
    </div>}

    {tab === "sugestoes" && (!sug ? <EmptyState title="Sugestões exigem permissão de produtos" /> : <>
      <p className="mb-3 flex items-start gap-2 text-sm text-ad-ink-2"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-ad-muted" aria-hidden />Sugestões determinísticas e explicáveis: vendas, estoque, visitas, carrinho, margem e datas comerciais. O desconto sugerido respeita a margem mínima da loja quando há custo. Nenhuma é aplicada sozinha.</p>
      {sug.suggestions.length === 0 ? <EmptyState title="Nenhuma sugestão agora" /> : <ul className="grid gap-3 lg:grid-cols-2" aria-label="Sugestões">{sug.suggestions.map((s) => <SuggestionCard key={s.key} s={s} canCost={canCost} />)}</ul>}
      {sug.empty.length > 0 && <Section title="Tipos sem sugestão agora (e por quê)">
        <ul className="grid gap-1 text-sm">{sug.empty.map((e) => <li key={e.type}><span className="font-medium">{SUGGESTION_LABEL[e.type]}:</span> <span className="text-ad-muted">{e.reason}</span></li>)}</ul></Section>}
    </>)}
  </div>);
}
