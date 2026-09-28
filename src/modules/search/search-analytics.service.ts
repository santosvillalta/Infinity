/**
 * MÉTRICAS DA BUSCA (24B.2.5) — painel. Denominadores explícitos (nada de misturar visualização de página com busca):
 *  buscas            = contextos de busca (1 por busca renderizada e vista; refresh/voltar não contam)
 *  sem resultado     = buscas com 0 resultado / buscas
 *  CTR               = buscas com ≥1 clique / buscas COM resultado
 *  reformulação      = buscas seguidas de outra busca diferente na mesma sessão em até 5 min / buscas
 *  carrinho depois   = buscas com clique cujo produto clicado foi ao carrinho na mesma sessão em até 30 min / buscas com clique
 *  checkout depois   = buscas com clique seguidas de início de checkout na sessão em até 60 min / buscas com clique
 *  compra depois     = buscas com clique cujo produto clicado foi comprado (sessão do pedido) em até 24 h / buscas com clique
 * Bots e sessões suspeitas (busca demais) ficam fora. Leitura com finance.read.
 */
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { SEARCH, SEARCH_INSIGHTS as T } from "@config/search";
import type { Range } from "@/modules/insights/insights.service";
import { searchProducts } from "./search.service";
import { queryStats } from "./search-insights.service";

export type Funnel = { searches: number; withResults: number; zero: number; clicked: number; reformulated: number; cartAfter: number; checkoutAfter: number; purchaseAfter: number; suspiciousSessions: number;
  rates: { zero: number | null; ctr: number | null; reformulation: number | null; cart: number | null; checkout: number | null; purchase: number | null } };

const rate = (a: number, b: number) => (b > 0 ? a / b : null);
const iv = (ms: number) => `${Math.round(ms / 60_000)} minutes`;

export async function searchFunnel(user: SessionUser, r: Range, opts: { device?: string; query?: string } = {}): Promise<Funnel> {
  requirePermission(user, "finance.read");
  const dev = opts.device && opts.device !== "all" ? opts.device : null;
  const [row] = await db.$queryRaw<{ searches: bigint; with_results: bigint; zero: bigint; clicked: bigint; reformulated: bigint; cart_after: bigint; checkout_after: bigint; purchase_after: bigint; suspicious: bigint }[]>`
    WITH s AS (SELECT session_id, occurred_at, device, meta->>'sc' AS sc, meta->>'q' AS q, (meta->>'n')::int AS n FROM analytics_events
                WHERE type = 'search_submitted' AND NOT is_bot AND session_id IS NOT NULL AND occurred_at >= ${r.from} AND occurred_at <= ${r.to}
                  ${dev ? Prisma.sql`AND device = ${dev}` : Prisma.empty} ${opts.query ? Prisma.sql`AND meta->>'q' = ${opts.query}` : Prisma.empty}),
    sus AS (SELECT session_id FROM s GROUP BY session_id HAVING count(*) > ${T.suspiciousSearchesPerSession}),
    ok AS (SELECT * FROM s WHERE session_id NOT IN (SELECT session_id FROM sus)),
    fc AS (SELECT DISTINCT ON (meta->>'sc') meta->>'sc' AS sc, product_id, occurred_at, session_id FROM analytics_events
            WHERE type = 'search_result_clicked' AND NOT is_bot AND meta->>'sc' IN (SELECT sc FROM ok) ORDER BY meta->>'sc', occurred_at),
    ref AS (SELECT DISTINCT meta->>'fromSc' AS sc FROM analytics_events WHERE type = 'search_reformulated' AND NOT is_bot AND meta->>'fromSc' IN (SELECT sc FROM ok))
    SELECT count(*) AS searches, count(*) FILTER (WHERE n > 0) AS with_results, count(*) FILTER (WHERE n = 0) AS zero,
           count(*) FILTER (WHERE sc IN (SELECT sc FROM fc)) AS clicked, count(*) FILTER (WHERE sc IN (SELECT sc FROM ref)) AS reformulated,
           (SELECT count(*) FROM fc WHERE EXISTS (SELECT 1 FROM analytics_events a WHERE a.type = 'add_to_cart' AND a.session_id = fc.session_id AND a.product_id = fc.product_id
              AND a.occurred_at BETWEEN fc.occurred_at AND fc.occurred_at + ${iv(SEARCH.attribution.cartAfterClickMs)}::interval)) AS cart_after,
           (SELECT count(*) FROM fc WHERE EXISTS (SELECT 1 FROM analytics_events a WHERE a.type = 'checkout_started' AND a.session_id = fc.session_id
              AND a.occurred_at BETWEEN fc.occurred_at AND fc.occurred_at + ${iv(SEARCH.attribution.checkoutAfterClickMs)}::interval)) AS checkout_after,
           (SELECT count(*) FROM fc WHERE EXISTS (SELECT 1 FROM analytics_events a WHERE a.type = 'purchase_completed' AND a.session_id = fc.session_id AND a.product_id = fc.product_id
              AND a.occurred_at BETWEEN fc.occurred_at AND fc.occurred_at + ${iv(SEARCH.attribution.purchaseAfterClickMs)}::interval)) AS purchase_after,
           (SELECT count(*) FROM sus) AS suspicious
      FROM (SELECT DISTINCT ON (sc) * FROM ok) x`;
  const n = (v: bigint) => Number(v);
  const f = { searches: n(row.searches), withResults: n(row.with_results), zero: n(row.zero), clicked: n(row.clicked), reformulated: n(row.reformulated),
    cartAfter: n(row.cart_after), checkoutAfter: n(row.checkout_after), purchaseAfter: n(row.purchase_after), suspiciousSessions: n(row.suspicious) };
  return { ...f, rates: { zero: rate(f.zero, f.searches), ctr: rate(f.clicked, f.withResults), reformulation: rate(f.reformulated, f.searches),
    cart: rate(f.cartAfter, f.clicked), checkout: rate(f.checkoutAfter, f.clicked), purchase: rate(f.purchaseAfter, f.clicked) } };
}

export type TermDetail = {
  query: string; funnel: Funnel;
  daily: { day: string; searches: number; zero: number }[];
  devices: { device: string; searches: number; clicked: number }[];
  reformulatedTo: { q: string; sessions: number }[]; reformulatedFrom: { q: string; sessions: number }[];
  clicked: { productId: string; name: string; category: string | null; categoryId: string | null; sessions: number }[];
  currentResults: { id: string; name: string; slug: string }[];
  aliases: { id: string; term: string; kind: string; isActive: boolean }[];
};

/** Drill-down de UMA consulta (normalizada). Consultas vizinhas só aparecem com 2+ sessões (nada de texto raro de uma pessoa). */
export async function termDetail(user: SessionUser, query: string, r: Range): Promise<TermDetail> {
  requirePermission(user, "finance.read");
  const q = query.slice(0, SEARCH.maxQueryLength);
  const [funnel, daily, devices, to, from, clicked, current, aliases] = await Promise.all([
    searchFunnel(user, r, { query: q }),
    db.$queryRaw<{ day: string; searches: bigint; zero: bigint }[]>`
      SELECT ((occurred_at AT TIME ZONE 'America/Sao_Paulo')::date)::text AS day, count(DISTINCT meta->>'sc') AS searches, count(DISTINCT meta->>'sc') FILTER (WHERE (meta->>'n')::int = 0) AS zero
        FROM analytics_events WHERE type = 'search_submitted' AND NOT is_bot AND meta->>'q' = ${q} AND occurred_at >= ${r.from} AND occurred_at <= ${r.to} GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ device: string; searches: bigint; clicked: bigint }[]>`
      SELECT s.device, count(DISTINCT s.meta->>'sc') AS searches,
             count(DISTINCT s.meta->>'sc') FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events c WHERE c.type = 'search_result_clicked' AND c.meta->>'sc' = s.meta->>'sc')) AS clicked
        FROM analytics_events s WHERE s.type = 'search_submitted' AND NOT s.is_bot AND s.meta->>'q' = ${q} AND s.occurred_at >= ${r.from} AND s.occurred_at <= ${r.to} GROUP BY 1`,
    db.$queryRaw<{ q: string; sessions: bigint }[]>`
      SELECT meta->>'to' AS q, count(DISTINCT session_id) AS sessions FROM analytics_events WHERE type = 'search_reformulated' AND NOT is_bot AND meta->>'from' = ${q}
         AND occurred_at >= ${r.from} AND occurred_at <= ${r.to} AND meta->>'to' NOT LIKE '%[%' GROUP BY 1 HAVING count(DISTINCT session_id) >= 2 ORDER BY 2 DESC LIMIT 10`,
    db.$queryRaw<{ q: string; sessions: bigint }[]>`
      SELECT meta->>'from' AS q, count(DISTINCT session_id) AS sessions FROM analytics_events WHERE type = 'search_reformulated' AND NOT is_bot AND meta->>'to' = ${q}
         AND occurred_at >= ${r.from} AND occurred_at <= ${r.to} AND meta->>'from' NOT LIKE '%[%' GROUP BY 1 HAVING count(DISTINCT session_id) >= 2 ORDER BY 2 DESC LIMIT 10`,
    // cliques: na própria busca OU na busca seguinte depois de reformular a partir dela
    db.$queryRaw<{ product_id: string; name: string; category: string | null; category_id: string | null; sessions: bigint }[]>`
      WITH ctx AS (SELECT meta->>'sc' AS sc FROM analytics_events WHERE type = 'search_submitted' AND meta->>'q' = ${q} AND occurred_at >= ${r.from} AND occurred_at <= ${r.to}
                   UNION SELECT meta->>'sc' FROM analytics_events WHERE type = 'search_reformulated' AND meta->>'from' = ${q} AND occurred_at >= ${r.from} AND occurred_at <= ${r.to})
      SELECT c.product_id::text, p.name, cat.name AS category, p.category_id::text AS category_id, count(DISTINCT c.session_id) AS sessions
        FROM analytics_events c JOIN products p ON p.id = c.product_id LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE c.type = 'search_result_clicked' AND NOT c.is_bot AND c.meta->>'sc' IN (SELECT sc FROM ctx)
       GROUP BY 1, 2, 3, 4 ORDER BY sessions DESC LIMIT 10`,
    searchProducts(q, { limit: 5 }),
    db.searchAlias.findMany({ where: { termNormalized: q }, select: { id: true, term: true, kind: true, isActive: true }, orderBy: { createdAt: "desc" } }),
  ]);
  const prods = current.ids.length ? await db.product.findMany({ where: { id: { in: current.ids } }, select: { id: true, name: true, slug: true } }) : [];
  const pos = new Map(current.ids.map((id, i) => [id, i]));
  return {
    query: q, funnel,
    daily: daily.map((d) => ({ day: d.day, searches: Number(d.searches), zero: Number(d.zero) })),
    devices: devices.map((d) => ({ device: d.device, searches: Number(d.searches), clicked: Number(d.clicked) })),
    reformulatedTo: to.map((x) => ({ q: x.q, sessions: Number(x.sessions) })), reformulatedFrom: from.map((x) => ({ q: x.q, sessions: Number(x.sessions) })),
    clicked: clicked.map((c) => ({ productId: c.product_id, name: c.name, category: c.category, categoryId: c.category_id, sessions: Number(c.sessions) })),
    currentResults: prods.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!),
    aliases,
  };
}

/** Efeito de um termo adicionado: mesma consulta, 14 dias antes × desde a criação (máx. 14 dias). Associação, não causa. */
export async function aliasImpact(user: SessionUser, alias: { termNormalized: string; createdAt: Date }) {
  const W = 14 * 86_400_000;
  const before = { from: new Date(alias.createdAt.getTime() - W), to: alias.createdAt, label: "14 dias antes", days: 14 };
  const after = { from: alias.createdAt, to: new Date(Math.min(Date.now(), alias.createdAt.getTime() + W)), label: "desde a criação", days: 14 };
  const [b, a] = await Promise.all([searchFunnel(user, before, { query: alias.termNormalized }), searchFunnel(user, after, { query: alias.termNormalized })]);
  return { before: b, after: a, enough: b.searches >= 10 && a.searches >= 10 };
}

/** Termos mais buscados (só com 3+ sessões distintas — nada de consulta rara de uma pessoa no painel). */
export async function topQueries(user: SessionUser, r: Range, limit = 15) {
  requirePermission(user, "finance.read");
  return (await queryStats(r, 3)).slice(0, limit);
}
