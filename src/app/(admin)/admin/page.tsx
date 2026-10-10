import Link from "next/link";
import { ArrowRight, CheckCircle2, AlertTriangle, TrendingDown, Info, Truck, ReceiptText, RotateCcw, MessagesSquare, FileText, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { getOverview, getOperations, getNavBadges, periodInput, resolveRange, PRESETS, PRESET_LABEL, type PeriodInput } from "@/modules/insights/insights.service";
import { getBusinessOverview, type Reading } from "@/modules/insights/business-overview.service";
import { getAttentionSummary, PRIORITY_LABEL } from "@/modules/attention/attention.service";
import { STATE_LABEL } from "@config/attention";
import { money, pct } from "@/components/admin/finance-ui";
import { PageHeader, Section, Card, Feedback, EmptyState, ButtonLink, Badge, Select, Button, inputClass } from "@/components/admin/ui";
import { cn } from "@/components/admin/ui/cn";
import { todoView, type NavBadge } from "@/components/admin/todo-model";
import { SeverityBadge, Delta, qs } from "@/components/admin/insights-ui";
import { TrendChart, BarChart, RankBars, SplitBar, FunnelChart } from "@/components/admin/charts";

export const dynamic = "force-dynamic";

/** Cartão clicável: o número inteiro é um link para o detalhe que o compõe (1º <p> = rótulo, 2º = valor). */
function KpiLink({ href, label, value, hint, accent, children }: { href: string; label: string; value: string; hint?: string; accent: string; children?: React.ReactNode }) {
  return (
    <Link href={href} className="group relative block overflow-hidden rounded-xl border border-ad-line bg-ad-raised p-4 shadow-[var(--ad-shadow)] transition-colors hover:border-ad-line-strong">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} />
      <p className="flex items-center gap-1.5 text-xs font-medium text-ad-muted"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: accent }} />{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      <div className="mt-1">{children}</div>
      {hint && <p className="mt-1 text-xs text-ad-muted">{hint}</p>}
      <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-ad-ink-2 group-hover:underline">Ver detalhe <ArrowRight className="h-3 w-3" aria-hidden /></p>
    </Link>
  );
}

const READ_ICON = { success: CheckCircle2, warning: AlertTriangle, danger: TrendingDown, info: Info } as const;
const READ_TONE = { success: "border-ad-success/25 bg-ad-success-bg/50", warning: "border-ad-warning/25 bg-ad-warning-bg/50", danger: "border-ad-danger/25 bg-ad-danger-bg/50", info: "border-ad-line bg-ad-subtle" } as const;
const READ_LABEL = { success: "Indo bem", warning: "Atenção", danger: "Precisa de ação", info: "Oportunidade" } as const;
function ReadingCard({ r }: { r: Reading }) {
  const I = READ_ICON[r.tone];
  return (<li className={cn("rounded-xl border p-3 text-sm", READ_TONE[r.tone])}>
    <p className="flex items-start gap-2"><I aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0"><span className="sr-only">{READ_LABEL[r.tone]}: </span><span className="font-semibold">{r.title}</span>
      <span className="mt-0.5 block text-ad-ink-2">{r.detail}</span></span></p>
    {r.href && <Link href={r.href} className="mt-2 inline-flex min-h-10 items-center gap-1 text-xs font-medium hover:underline sm:min-h-0">{r.cta ?? "Ver"} <ArrowRight className="h-3 w-3" aria-hidden /></Link>}
  </li>);
}

/** Prévia UI/UX — "Para fazer agora": as MESMAS contagens dos números do menu (getNavBadges), no topo da Visão geral,
 *  cada uma com o destino da fila (ordem e regras em `todo-model.ts`; aqui só os ícones e o desenho). */
const TODO_ICON: Record<string, LucideIcon> = { "/admin/pedidos": ReceiptText, "/admin/atendimento": MessagesSquare, "/admin/pos-venda": RotateCcw, "/admin/operacao": Truck, "/admin/orcamentos": FileText };
function TodoStrip({ badges }: { badges: Record<string, NavBadge> | null }) {
  const view = todoView(badges);
  // leitura falhou: aviso neutro — nunca "tudo em dia" por suposição
  if (view.kind === "erro") return (<p role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-ad-warning/25 bg-ad-warning-bg px-4 py-3 text-sm text-ad-warning">
    <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />Não consegui carregar as pendências agora. Recarregue a página ou abra as filas pelo menu.</p>);
  // "em dia" só nas filas que esta pessoa acompanha (as contagens respeitam a permissão de cada uma)
  if (view.kind === "em-dia") return (<p className="mb-5 flex items-center gap-2 rounded-xl border border-ad-success/25 bg-ad-success-bg px-4 py-3 text-sm text-ad-success">
    <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />Tudo em dia: nada esperando a equipe nas filas que você acompanha.</p>);
  return (<section aria-labelledby="para-fazer" className="mb-5">
    <h2 id="para-fazer" className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ad-muted">Para fazer agora</h2>
    {/* celular: lista compacta (uma linha por fila, número à direita); a partir de `sm`: cartões com a explicação */}
    <ul className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5">
      {view.items.map((t) => { const I = TODO_ICON[t.href] ?? ArrowRight; const acao = t.severity === "acao";
        return (<li key={t.href}><Link href={t.href} className={cn("group flex h-full min-h-14 items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors sm:flex-col sm:items-stretch sm:gap-0 sm:p-3",
          acao ? "border-ad-danger/30 bg-ad-danger-bg/60 hover:border-ad-danger/60" : "border-ad-warning/30 bg-ad-warning-bg/60 hover:border-ad-warning/60")}>
          <span className={cn("flex min-w-0 flex-1 items-center gap-2 text-sm font-medium sm:flex-none sm:text-xs", acao ? "text-ad-danger" : "text-ad-warning")}><I aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="truncate">{t.title}</span></span>
          <span className="text-xl font-semibold tabular-nums tracking-tight sm:mt-1 sm:text-2xl">{t.count}</span>
          <span className="mt-0.5 hidden text-xs text-ad-ink-2 sm:line-clamp-2">{t.hint}</span>
          <span className="inline-flex items-center gap-1 text-xs font-semibold group-hover:underline sm:mt-auto sm:pt-2"><span className="sr-only sm:not-sr-only">{t.cta}</span><ArrowRight aria-hidden="true" className="h-4 w-4 sm:h-3 sm:w-3" /></span>
        </Link></li>); })}
    </ul>
  </section>);
}

/** Filtros (GET, sem JavaScript): período, datas, canal, categoria e produto. O servidor valida tudo (allowlist). */
function Filters({ f, categories, products }: { f: PeriodInput; categories: { id: string; name: string }[]; products: { id: string; name: string }[] }) {
  return (<form action="/admin" method="get" className="mb-5 grid gap-3 rounded-xl border border-ad-line bg-ad-raised p-3" aria-label="Filtros">
    <nav aria-label="Período" className="flex flex-wrap gap-1">{PRESETS.filter((p) => p !== "personalizado").map((p) => (
      <Link key={p} href={`/admin${qs(f, { periodo: p })}`} aria-current={f.periodo === p ? "page" : undefined}
        className={cn("inline-flex min-h-10 items-center rounded-lg px-3 text-sm sm:min-h-8", f.periodo === p ? "bg-ad-accent font-medium text-ad-on-accent" : "text-ad-muted hover:bg-ad-subtle hover:text-ad-ink")}>{PRESET_LABEL[p]}</Link>))}</nav>
    {/* prévia UI/UX: o avançado fica atrás de "Mais filtros" (docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md §2); abre sozinho quando há filtro em uso */}
    <details open={Boolean(f.de || f.ate || (f.canal && f.canal !== "all") || f.categoria || f.produto)} className="group">
    <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 text-sm text-ad-ink-2 hover:bg-ad-subtle sm:min-h-8 [&::-webkit-details-marker]:hidden">
      <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />Mais filtros<span className="text-xs text-ad-muted">(datas, canal, categoria, produto)</span></summary>
    <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-6 md:items-end">
      <label className="text-xs text-ad-muted">De<input type="date" name="de" defaultValue={f.de} className={cn(inputClass, "mt-1")} /></label>
      <label className="text-xs text-ad-muted">Até<input type="date" name="ate" defaultValue={f.ate} className={cn(inputClass, "mt-1")} /></label>
      <label className="text-xs text-ad-muted">Canal<Select name="canal" defaultValue={f.canal} className="mt-1"><option value="all">Todos</option><option value="site">Loja própria</option><option value="mercado_livre">Mercado Livre</option></Select></label>
      <label className="text-xs text-ad-muted">Categoria<Select name="categoria" defaultValue={f.categoria ?? ""} className="mt-1"><option value="">Todas</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></label>
      <label className="col-span-2 text-xs text-ad-muted md:col-span-1">Produto<Select name="produto" defaultValue={f.produto ?? ""} className="mt-1"><option value="">Todos</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
      <div className="col-span-2 flex gap-2 md:col-span-1"><input type="hidden" name="periodo" value={f.periodo === "personalizado" ? "30d" : f.periodo} /><Button type="submit" variant="secondary" className="w-full">Aplicar</Button></div>
    </div>
    <p className="mt-2 text-[11px] text-ad-muted">Para um intervalo personalizado, preencha as duas datas. Canal Shopee ainda não existe como canal de venda (só referência no calendário).</p>
    </details>
  </form>);
}

export default async function AdminHome({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const semPermissao = sp["sem-permissao"] === "1";
  // as duas datas preenchidas = período personalizado; senão vale o atalho (link) — personalizado sem datas cai em 30 dias
  let f = periodInput.parse({ ...sp, periodo: sp.de && sp.ate ? "personalizado" : sp.periodo === "personalizado" ? "30d" : sp.periodo });
  let erroPeriodo: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erroPeriodo = e.message; f = periodInput.parse({}); }
  const [ov, bo] = await Promise.all([getOverview(user, f), getBusinessOverview(user, f)]);
  const ops = user.permissions.includes("orders.read") ? await getOperations(user, { filtro: "a_enviar" }) : null;
  const todo = await getNavBadges(user).catch(() => null);                 // null = não deu para ler (≠ "nada pendente")
  const k = ov.kpis;
  const d = (m: string) => `/admin/indicadores/${m}${qs(f)}`;
  const att = k ? await getAttentionSummary(user, {}) : null;
  const products = k ? await db.product.findMany({ where: { deletedAt: null, status: "active" }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 300 }) : [];
  const c = bo.charts;
  const dayHref = (from: string, to: string, m = "faturamento") => `/admin/indicadores/${m}${qs({ ...f, periodo: "personalizado", de: from, ate: to })}`;
  const scopeLabel = [ov.range.label, f.canal === "site" ? "loja própria" : f.canal === "mercado_livre" ? "Mercado Livre" : null,
    f.categoria ? bo.categories?.find((x) => x.id === f.categoria)?.name : null, f.produto ? products.find((p) => p.id === f.produto)?.name : null].filter(Boolean).join(" · ");
  const bucketLabel = bo.bucket === "day" ? "por dia" : bo.bucket === "week" ? "por semana" : "por mês";
  const convCur = c?.funnel?.finalConversion ?? null;

  return (
    <div>
      <PageHeader title="Visão geral" description={scopeLabel} />
      {semPermissao && <Feedback kind="warning">Você não tem acesso àquela área.</Feedback>}
      {erroPeriodo && <Feedback kind="error">{erroPeriodo} Mostrando os últimos 30 dias.</Feedback>}
      <TodoStrip badges={todo} />
      {k && <Filters f={f} categories={bo.categories ?? []} products={products} />}

      {k && <section aria-label="Situação geral" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiLink accent="var(--ad-c-revenue)" href={d("faturamento")} label="Faturamento" value={money(k.current.revenueCents)} hint={`${k.current.items} item(ns) vendidos`}><Delta cur={k.current.revenueCents} prev={k.previous.revenueCents} /></KpiLink>
        <KpiLink accent="var(--ad-c-orders)" href={d("pedidos")} label="Pedidos" value={String(k.current.orders)} hint="Pedidos distintos (todos os canais do filtro)"><Delta cur={k.current.orders} prev={k.previous.orders} /></KpiLink>
        <KpiLink accent="var(--ad-c-ticket)" href={d("ticket")} label="Ticket médio" value={money(k.current.ticketCents)} hint="Faturamento ÷ pedidos"><Delta cur={k.current.ticketCents} prev={k.previous.ticketCents} /></KpiLink>
        <KpiLink accent="var(--ad-c-profit)" href={d("lucro")} label="Lucro" value={money(k.current.profitCents)}
          hint={k.current.profitCents === null ? `Indisponível: ${k.current.missingCostLines} venda(s) sem custo cadastrado` : `Margem ${pct(k.current.marginRatio)}`}>
          <Delta cur={k.current.profitCents} prev={k.previous.profitCents} /></KpiLink>
        <KpiLink accent="var(--ad-c-conv)" href={`/admin/analytics${qs(f)}`} label="Conversão do site" value={convCur == null ? "—" : pct(convCur)} hint={c?.funnel ? `${c.funnel.steps[0].sessions} sessão(ões) com visita${c.funnel.lowSample ? " · amostra pequena" : ""}` : "Só loja própria"} />
      </section>}

      {c && <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Section landmark title="Faturamento" description={`${bucketLabel} · clique num ponto para ver os pedidos daquele período`} className="mt-0 lg:col-span-2">
          <TrendChart title="Faturamento" format={(v) => money(Math.round(v))}
            points={c.current.map((p, i) => ({ key: p.key, label: p.label, value: p.revenueCents, prev: c.previous[i]?.revenueCents ?? null, href: dayHref(p.from, p.to) }))} />
        </Section>
        <div className="grid content-start gap-5">
          <Section landmark title="Por canal" description="Faturamento do período" className="mt-0">
            <SplitBar format={(v) => money(v)} parts={[{ key: "site", label: "Site Infinity", value: c.channels.site, color: "var(--ad-c-site)", href: `/admin/canais/site${qs(f)}` },
              { key: "ml", label: "Mercado Livre", value: c.channels.ml, color: "var(--ad-c-ml)", href: `/admin/canais/mercado_livre${qs(f)}` }]} />
            <p className="mt-2 text-xs text-ad-muted">Shopee: sem canal de venda configurado.</p>
          </Section>
          {bo.promos && <Section landmark title="Promoções" description="No período" className="mt-0" actions={<ButtonLink href="/admin/promocoes" size="sm" variant="ghost">Central</ButtonLink>}>
            <p className="text-sm"><b className="tabular-nums">{bo.promos.active}</b> ativa(s) agora</p>
            <p className="mt-1 text-sm">Vendas com promoção: <b className="tabular-nums">{bo.promos.summary.units}</b> un. · {bo.promos.summary.orders} pedido(s){bo.promos.summary.revenueCents != null && <> · {money(bo.promos.summary.revenueCents)}</>}</p>
            {bo.promos.summary.discountCents != null && bo.promos.summary.discountCents > 0 && <p className="mt-1 text-xs text-ad-muted">Desconto concedido: {money(bo.promos.summary.discountCents)}</p>}
          </Section>}
        </div>
      </div>}

      {bo.readings.length > 0 && <Section landmark title="Leitura do negócio" description="O que vai bem, o que pede atenção e oportunidades — cada item com o número que o sustenta. Nada é alterado sozinho.">
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{bo.readings.slice(0, 9).map((r) => <ReadingCard key={r.key} r={r} />)}</ul>
      </Section>}

      {c && <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section landmark title="Pedidos" description={bucketLabel} className="mt-0">
          <BarChart title="Pedidos" format={(v) => String(Math.round(v))} points={c.current.map((p) => ({ key: p.key, label: p.label, value: p.orders, href: dayHref(p.from, p.to, "pedidos") }))} />
        </Section>
        {bo.visibility.canCost ? <Section landmark title="Lucro" description={`${bucketLabel} · sem custo cadastrado o ponto fica em branco (nunca zero inventado)`} className="mt-0">
          <TrendChart title="Lucro" color="var(--ad-c-profit)" format={(v) => money(Math.round(v))} emptyText="Sem lucro calculável no período (vendas sem custo cadastrado)."
            points={c.current.map((p, i) => ({ key: p.key, label: p.label, value: p.profitCents, prev: c.previous[i]?.profitCents ?? null, href: dayHref(p.from, p.to, "lucro"), hint: p.marginRatio != null ? `margem ${pct(p.marginRatio)}` : undefined }))} />
        </Section> : <Section landmark title="Lucro" className="mt-0"><p className="text-sm text-ad-muted">Lucro e margem por período exigem acesso a custos.</p></Section>}
        <Section landmark title="Mais vendidos" description="Por faturamento no período" className="mt-0">
          <RankBars format={(v) => money(v)} empty="Nenhuma venda no período." items={c.top.map((t) => ({ key: t.id, label: t.name, value: t.revenueCents, href: `/admin/produtos/${t.id}?aba=desempenho`,
            // margem negativa = vermelho; abaixo de 15% = amarelo (texto diz "margem baixa" — cor nunca sozinha)
            tone: t.marginRatio == null ? undefined : t.marginRatio < 0 ? "danger" as const : t.marginRatio < 0.15 ? "warning" as const : undefined,
            sub: `${t.units} un.${t.marginRatio != null ? ` · margem ${pct(t.marginRatio)}${t.marginRatio < 0 ? " — vendendo no prejuízo" : t.marginRatio < 0.15 ? " — margem baixa" : ""}` : ""}` }))} />
        </Section>
        <Section landmark title="Funil de compra (site)" description="Sessões que avançaram de uma etapa para a seguinte" className="mt-0" actions={<ButtonLink href={`/admin/analytics${qs(f)}`} size="sm" variant="ghost">Detalhe</ButtonLink>}>
          {c.funnel ? <FunnelChart steps={c.funnel.steps} /> : <p className="text-sm text-ad-muted">O funil é do site — não se aplica ao filtro Mercado Livre.</p>}
        </Section>
      </div>}

      {bo.stock && <Section landmark title="Estoque parado" description="Publicados, com estoque e sem venda há 60 dias" actions={<ButtonLink href="/admin/estoque" size="sm" variant="ghost">Estoque</ButtonLink>}>
        {bo.stock.stale.length === 0 ? <p className="text-sm text-ad-muted">Nenhum produto parado. {bo.stock.outOfStock > 0 && `${bo.stock.outOfStock} produto(s) publicado(s) sem estoque.`}</p>
          : <RankBars format={(v) => `${v} un.`} items={bo.stock.stale.map((s) => ({ key: s.id, label: s.name, value: s.available, href: `/admin/produtos/${s.id}?aba=estoque`, tone: "warning" as const, sub: "parado há mais de 60 dias" }))} />}
        {bo.stock.staleCount > bo.stock.stale.length && <p className="mt-2 text-xs text-ad-muted">E mais {bo.stock.staleCount - bo.stock.stale.length}.</p>}
      </Section>}

      {bo.suggestions.length > 0 && <Section landmark title="Oportunidades de promoção" description="Sugestões explicáveis — nada é aplicado sem revisar a prévia e confirmar." actions={<ButtonLink href="/admin/promocoes?aba=sugestoes" size="sm" variant="ghost">Todas</ButtonLink>}>
        <ul className="grid gap-3 md:grid-cols-3">{bo.suggestions.map((s) => (<li key={s.key} className="rounded-xl border border-ad-line p-3 text-sm">
          <p className="font-semibold">{s.title}</p><p className="mt-1 text-ad-ink-2">{s.reason}</p>
          {s.discount && <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs"><Badge tone="info">{`Desconto sugerido ${s.discount.value}%`}</Badge>
            <Badge tone={s.risk.level === "alto" ? "danger" : s.risk.level === "médio" ? "warning" : "success"}>{`Risco ${s.risk.level}`}</Badge></p>}
          <Link href={s.cta.href} className="mt-2 inline-flex min-h-10 items-center gap-1 text-xs font-medium hover:underline sm:min-h-0">{s.cta.label} <ArrowRight className="h-3 w-3" aria-hidden /></Link></li>))}</ul>
      </Section>}

      {att && (att.counts.total > 0 ? <Section landmark title="Precisa da sua atenção" description="Prioridade calculada pelos números; nada é alterado sozinho."
        actions={<ButtonLink href="/admin/atencao" variant="secondary" size="sm">Ver Centro de Atenção</ButtonLink>}>
        <p className="mb-3 flex flex-wrap gap-4 text-sm">
          <Link className="underline-offset-2 hover:underline" href="/admin/atencao?prioridade=alta"><b>{att.altaAtivos}</b> item(ns) de alta prioridade</Link>
          <Link className="underline-offset-2 hover:underline" href="/admin/atencao?estado=em_analise"><b>{att.emAnalise}</b> em análise</Link>
        </p>
        <ul className="divide-y divide-ad-line text-sm">{att.top.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <Link className="underline-offset-2 hover:underline" href={`/admin/atencao/${i.id.replace(/^atencao:/, "")}`}>{i.title}</Link>
            <span className="text-xs text-ad-muted">{PRIORITY_LABEL[i.priority]} · {STATE_LABEL[i.state]}</span>
          </li>))}</ul>
      </Section> : null)}

      <Section landmark title="Precisa de atenção" description="Ordenado do mais urgente. Cada linha leva à lista correspondente.">
        {ov.attention.length === 0 ? <EmptyState title="Nada para mostrar com o seu acesso" /> : (
          <ul className="divide-y divide-ad-line">
            {ov.attention.map((a) => (
              <li key={a.key}>
                <Link href={a.href} className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2 hover:bg-ad-subtle/60">
                  <span><span className="font-semibold tabular-nums">{a.count}</span> {a.label}<span className="block text-xs text-ad-muted">{a.hint}</span></span>
                  <SeverityBadge s={a.severity} />
                </Link>
              </li>))}
          </ul>)}
      </Section>

      {ops && <Section landmark title="Operação de hoje" description="Pedidos pagos que ainda precisam sair." actions={<ButtonLink href="/admin/operacao" size="sm" variant="secondary">Abrir operação</ButtonLink>}>
        {ops.rows.length === 0 ? <EmptyState title="Nenhum pedido para despachar" description="Quando um pedido for pago, ele aparece aqui com a próxima ação." /> : (
          <ul className="divide-y divide-ad-line text-sm">
            {ops.rows.slice(0, 5).map((r) => (
              <li key={r.orderId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><Link href={`/admin/pedidos/${r.orderId}`} className="font-medium underline-offset-2 hover:underline">#{r.number}</Link>{" "}
                  {r.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} <span className="text-ad-muted">· {r.city ?? "—"}/{r.uf ?? "—"}</span></span>
                <span className="flex items-center gap-2">{r.late && <SeverityBadge s="acao" />}<Badge>{r.nextAction}</Badge></span>
              </li>))}
          </ul>)}
      </Section>}

      {!k && !ops && <Card className="mt-4 p-4 text-sm">Use o menu ao lado para suas tarefas do dia.</Card>}
    </div>
  );
}
