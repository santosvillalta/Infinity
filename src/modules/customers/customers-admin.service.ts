/**
 * Painel › Clientes, PR A (docs/05-seguranca/R-223_TELA_CLIENTES.md): visão geral e lista. SÓ LEITURA e só a Administração
 * (`customers.overview`). Regras (§2 do documento):
 * - dinheiro só pela view `v_sale_lines_profit` do Financeiro (canal site; só pedido pago; estorno confirmado descontado);
 * - `deleted_at IS NULL` em toda consulta; visitante (`is_guest`) só entra se fez pedido;
 * - documento sai mascarado; sem IP, cartão, senha ou endereço completo;
 * - abrir grava `customers.list.viewed` ANTES de ler (sem o texto buscado). Falhou o registro → erro, nada é lido.
 * Busca, filtros, ordenação e páginas são feitos no banco, com SQL parametrizado e listas fechadas (Zod).
 * Rápida com muita venda (docs/03-funcionalidades/LISTA_CLIENTES_RAPIDA.md): a view de vendas custa por pedido pago, então a lista só a soma
 * para os clientes da PÁGINA (como a ficha) quando a ordem/filtro não dependem de compra, e os números do topo leem a view UMA vez e ficam
 * guardados por pouco tempo em memória.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { audit as auditLog } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { maskDocument } from "@/modules/privacy/privacy-export.service";
import { createSwrCache, type SwrCache } from "./overview-cache";

const PERM = "customers.overview" as const;
const GONE_DAYS = 90;
const opt = <T extends z.ZodTypeAny>(s: T) => s.optional().catch(undefined);
const flag = opt(z.enum(["1"]));

export const SORTS = ["name", "city", "situation", "createdAt", "lastSeen", "paidOrders", "paidCents", "lastPaid"] as const;
export type CustomerSort = (typeof SORTS)[number];

export const customerListQuery = z.object({
  q: opt(z.string().trim().max(120)),
  tipo: opt(z.enum(["conta", "sem"])),
  conta: opt(z.enum(["entrou", "nunca", "confirmar"])),
  compra: opt(z.enum(["sim", "nunca", "recorrente", "sumido"])),
  pessoa: opt(z.enum(["pf", "pj"])),
  uf: opt(z.string().regex(/^[A-Z]{2}$/)),
  cadastro: opt(z.enum(["7", "30", "90"])),
  parceiro: flag, cupom: flag, carrinho: flag, atendimento: flag,
  sort: z.enum(SORTS).catch("createdAt").default("createdAt"),
  dir: z.enum(["asc", "desc"]).catch("desc").default("desc"),
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(20).default(20),
});
export type CustomerListQuery = z.infer<typeof customerListQuery>;
export const FILTER_KEYS = ["tipo", "conta", "compra", "pessoa", "uf", "cadastro", "parceiro", "cupom", "carrinho", "atendimento"] as const;

export type CustomerSituation = "sem_conta" | "falta_confirmar" | "sumido" | "recorrente" | "comprou" | "nao_comprou";
export type CustomerRow = {
  id: string; name: string; companyName: string | null; email: string; phone: string | null; document: string | null; company: boolean;
  city: string | null; uf: string | null; hasAccount: boolean; situation: CustomerSituation;
  createdAt: Date; lastSeenAt: Date | null; paidOrders: number; paidCents: number; lastPaidAt: Date | null;
};
export type CustomersOverview = {
  accounts: number; loggedIn: number; newAccounts30: number; newAccountsPrev30: number; unconfirmed: number; gone: number;
  buyers: number; repeatBuyers: number; paidOrders: number; paidCents: number; avgOrderCents: number | null;
  newAccountsByMonth: { month: string; count: number }[]; topStates: { uf: string; paidCents: number }[];
};

/**
 * Linhas de venda do Financeiro de UM cliente (r310, B3): os pedidos dele são separados ANTES de a view somar (o filtro por pedido entra
 * na partição da view), em vez de calcular os da loja inteira e filtrar depois. Mesma view, mesmo resultado.
 */
export const salesOf = (customerId: string | string[]) => Prisma.sql`(SELECT s.* FROM orders mine
  CROSS JOIN LATERAL (SELECT * FROM v_sale_lines_profit v WHERE v.order_ref = mine.id OFFSET 0) s
  WHERE ${typeof customerId === "string" ? Prisma.sql`mine.customer_id = ${customerId}::uuid` : Prisma.sql`mine.customer_id = ANY(${customerId}::uuid[])`})`;

/**
 * Quais partes de `base` calcular. `paid`: "all" = view de vendas (loja inteira, ou só `only`); "none" = sem compra (zeros/NULL: só quando a
 * ordem e os filtros não usam compra); "lines" = a partir de um CTE `lines` já lido em `pre` (uma leitura só da view). `city` e `seen`
 * (cidade e última sessão) só são calculados quando alguém precisa deles.
 */
type Parts = { paid: "all" | "none" | "lines"; city: boolean; seen: boolean; pre?: Prisma.Sql };
const FULL: Parts = { paid: "all", city: true, seen: true };

/** Base: um cliente por linha, com o que a lista, os números e a ficha usam. `now` vem de fora (testes e fuso); `only` = um cliente (ficha) ou vários (página da lista). */
export function base(now: Date, only?: string | string[], parts: Parts = FULL) {
  const one = (column: Prisma.Sql) => (only === undefined ? Prisma.empty
    : typeof only === "string" ? Prisma.sql`AND ${column} = ${only}::uuid` : Prisma.sql`AND ${column} = ANY(${only}::uuid[])`);
  const paidSql = parts.paid === "none"
    ? Prisma.sql`SELECT NULL::uuid AS customer_id, 0::int AS paid_orders, 0::bigint AS paid_cents, NULL::timestamptz AS last_paid_at, NULL::timestamptz AS first_paid_at WHERE FALSE`
    : parts.paid === "lines"
      ? Prisma.sql`SELECT customer_id, COUNT(*)::int AS paid_orders, COALESCE(SUM(cents), 0)::bigint AS paid_cents, MAX(at) AS last_paid_at, MIN(at) AS first_paid_at FROM lines GROUP BY customer_id`
      : Prisma.sql`SELECT o.customer_id, COUNT(DISTINCT l.order_ref)::int AS paid_orders, COALESCE(SUM(l.revenue_cents), 0)::bigint AS paid_cents,
             MAX(l.ordered_at) AS last_paid_at, MIN(l.ordered_at) AS first_paid_at
        FROM ${only !== undefined ? salesOf(only) : Prisma.sql`v_sale_lines_profit`} l JOIN orders o ON o.id = l.order_ref
       WHERE l.channel_code = 'site' GROUP BY o.customer_id`;
  const seenJoin = parts.seen
    ? Prisma.sql`LEFT JOIN (SELECT customer_id, MAX(last_seen_at) AS last_seen_at FROM customer_sessions WHERE TRUE ${one(Prisma.sql`customer_id`)} GROUP BY customer_id) s ON s.customer_id = c.id`
    : Prisma.empty;
  const seenCols = parts.seen ? Prisma.sql`s.last_seen_at, (s.customer_id IS NOT NULL) AS logged_in` : Prisma.sql`NULL::timestamptz AS last_seen_at, FALSE AS logged_in`;
  // cidade: endereço salvo; senão o do último pedido pago. Pedido feito SEM entrar na conta (`placed_without_account`) é só um e-mail digitado,
  // não prova de quem fez: só vale para visitante (`is_guest`), como na ficha (r310 M2)
  const cityJoins = parts.city ? Prisma.sql`
        LEFT JOIN LATERAL (SELECT a.city, a.state AS uf FROM addresses a WHERE a.customer_id = c.id ORDER BY a.is_default DESC, a.id LIMIT 1) ad ON TRUE
        LEFT JOIN LATERAL (SELECT o.shipping_address->>'city' AS city, o.shipping_address->>'state' AS uf FROM orders o
                            WHERE o.customer_id = c.id AND o.status IN ('paid','preparing','shipped','delivered') AND (c.is_guest OR NOT o.placed_without_account)
                            ORDER BY o.placed_at DESC LIMIT 1) oa ON TRUE` : Prisma.empty;
  const cityCols = parts.city ? Prisma.sql`COALESCE(ad.city, oa.city) AS city, upper(COALESCE(ad.uf, oa.uf)) AS uf` : Prisma.sql`NULL::text AS city, NULL::text AS uf`;
  return Prisma.sql`
    WITH ${parts.pre ?? Prisma.empty} paid AS (
      ${paidSql}
    ), b AS (
      SELECT c.id, c.name, c.company_name, c.email, c.phone, c.document, c.document_type, p.first_paid_at, c.is_guest, c.email_verified_at, c.created_at,
             (c.document_type = 'cnpj' OR c.company_name IS NOT NULL) AS company,
             COALESCE(p.paid_orders, 0) AS paid_orders, COALESCE(p.paid_cents, 0)::bigint AS paid_cents, p.last_paid_at,
             ${seenCols},
             ${cityCols}
        FROM customers c
        LEFT JOIN paid p ON p.customer_id = c.id
        ${seenJoin}${cityJoins}
       WHERE c.deleted_at IS NULL ${one(Prisma.sql`c.id`)}
         AND (NOT c.is_guest OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id))
    ), x AS (
      SELECT b.*, (b.last_paid_at IS NOT NULL AND b.last_paid_at <= ${now}::timestamptz - make_interval(days => ${GONE_DAYS}::int)) AS gone FROM b
    )`;
}

/** Busca da equipe (nunca identifica pessoa): ILIKE com curingas escapados; telefone também só pelos dígitos. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
function where(f: CustomerListQuery, now: Date) {
  const w: Prisma.Sql[] = [];
  if (f.q) {
    const pat = `%${likeEscape(f.q)}%`;
    const digits = f.q.replace(/\D/g, "");
    w.push(Prisma.sql`(x.name ILIKE ${pat} ESCAPE '\\' OR x.company_name ILIKE ${pat} ESCAPE '\\' OR x.email ILIKE ${pat} ESCAPE '\\'
      OR x.phone ILIKE ${pat} ESCAPE '\\'${digits.length >= 3 ? Prisma.sql` OR regexp_replace(COALESCE(x.phone, ''), '\\D', '', 'g') LIKE ${`%${digits}%`}` : Prisma.empty})`);
  }
  if (f.tipo === "conta") w.push(Prisma.sql`NOT x.is_guest`);
  if (f.tipo === "sem") w.push(Prisma.sql`x.is_guest`);
  if (f.conta === "entrou") w.push(Prisma.sql`NOT x.is_guest AND x.logged_in`);
  if (f.conta === "nunca") w.push(Prisma.sql`NOT x.is_guest AND NOT x.logged_in`);
  if (f.conta === "confirmar") w.push(Prisma.sql`NOT x.is_guest AND x.email_verified_at IS NULL`);
  if (f.compra === "sim") w.push(Prisma.sql`x.paid_orders > 0`);
  if (f.compra === "nunca") w.push(Prisma.sql`x.paid_orders = 0`);
  if (f.compra === "recorrente") w.push(Prisma.sql`x.paid_orders > 1`);
  if (f.compra === "sumido") w.push(Prisma.sql`x.gone`);
  if (f.pessoa === "pj") w.push(Prisma.sql`x.company`);
  if (f.pessoa === "pf") w.push(Prisma.sql`NOT x.company`);
  if (f.uf) w.push(Prisma.sql`x.uf = ${f.uf}`);
  if (f.cadastro) w.push(Prisma.sql`x.created_at >= ${now}::timestamptz - make_interval(days => ${Number(f.cadastro)}::int)`);
  if (f.parceiro) w.push(Prisma.sql`EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = x.id AND o.partner_id IS NOT NULL)`);
  if (f.cupom) w.push(Prisma.sql`EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = x.id AND o.coupon_code IS NOT NULL)`);
  if (f.carrinho) w.push(Prisma.sql`EXISTS (SELECT 1 FROM carts ca JOIN cart_items ci ON ci.cart_id = ca.id WHERE ca.customer_id = x.id AND ca.expires_at > ${now}::timestamptz)`);
  if (f.atendimento) w.push(Prisma.sql`EXISTS (SELECT 1 FROM support_cases sc WHERE sc.customer_id = x.id AND sc.status <> 'resolved')`);
  return w.length ? Prisma.sql`WHERE ${Prisma.join(w, " AND ")}` : Prisma.empty;
}

/** Situação (mesma regra da coluna e da ordenação). */
const SITUATION_SQL = Prisma.sql`CASE WHEN x.is_guest THEN 0 WHEN x.email_verified_at IS NULL THEN 1 WHEN x.gone THEN 2 WHEN x.paid_orders > 1 THEN 3 WHEN x.paid_orders = 1 THEN 4 ELSE 5 END`;
const SORT_SQL: Record<CustomerSort, Prisma.Sql> = {
  name: Prisma.sql`lower(x.name)`, city: Prisma.sql`lower(x.city)`, situation: SITUATION_SQL, createdAt: Prisma.sql`x.created_at`,
  lastSeen: Prisma.sql`x.last_seen_at`, paidOrders: Prisma.sql`x.paid_orders`, paidCents: Prisma.sql`x.paid_cents`, lastPaid: Prisma.sql`x.last_paid_at`,
};
export function situationOf(r: { is_guest: boolean; email_verified_at: Date | null; gone: boolean; paid_orders: number }): CustomerSituation {
  if (r.is_guest) return "sem_conta";
  if (!r.email_verified_at) return "falta_confirmar";
  if (r.gone) return "sumido";
  return r.paid_orders > 1 ? "recorrente" : r.paid_orders === 1 ? "comprou" : "nao_comprou";
}

type RawRow = { id: string; name: string; company_name: string | null; email: string; phone: string | null; document: string | null; company: boolean | null;
  city: string | null; uf: string | null; is_guest: boolean; email_verified_at: Date | null; created_at: Date; last_seen_at: Date | null;
  paid_orders: number; paid_cents: bigint; last_paid_at: Date | null; gone: boolean };

type Q = Pick<Prisma.TransactionClient, "$queryRaw">;
/** A ordem ou o filtro escolhidos dependem de compra (somar a loja inteira)? Senão a compra só é somada para os clientes da página. */
const PAID_SORTS: CustomerSort[] = ["paidOrders", "paidCents", "lastPaid", "situation"];
const needsPaid = (f: CustomerListQuery) => !!f.compra || PAID_SORTS.includes(f.sort);
const LIST_COLS = Prisma.sql`x.id, x.name, x.company_name, x.email, x.phone, x.document, x.company, x.city, x.uf, x.is_guest, x.email_verified_at, x.created_at,
           x.last_seen_at, x.paid_orders, x.paid_cents, x.last_paid_at, x.gone`;

async function readList(q: Q, f: CustomerListQuery, now: Date) {
  const w = where(f, now);
  const paid = needsPaid(f);
  const parts: Parts = { paid: paid ? "all" : "none", city: f.sort === "city" || !!f.uf, seen: f.sort === "lastSeen" || f.conta === "entrou" || f.conta === "nunca" };
  const dir = f.dir === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  // desempate por id no MESMO sentido: ordem total e estável entre páginas (NULLS LAST para colunas que podem faltar)
  const order = Prisma.sql`ORDER BY ${SORT_SQL[f.sort]} ${dir} NULLS LAST, x.id ${dir} LIMIT ${f.pageSize} OFFSET ${(f.page - 1) * f.pageSize}`;
  // 1ª leitura: só os ids da página e o total (COUNT(*) OVER). Sem compra na conta, a view de vendas nem entra aqui
  const page = await q.$queryRaw<{ id: string; total: bigint }[]>`${base(now, undefined, parts)}
    SELECT x.id, COUNT(*) OVER()::bigint AS total FROM x ${w} ${order}`;
  let total = page[0] ? Number(page[0].total) : 0;
  if (!page.length && f.page > 1) {   // página além do fim: o total sai de uma contagem (mesma resposta de antes)
    const [{ n }] = await q.$queryRaw<{ n: bigint }[]>`${base(now, undefined, parts)} SELECT COUNT(*)::bigint AS n FROM x ${w}`;
    total = Number(n);
  }
  // 2ª leitura: os dados completos (compra, cidade, última sessão) SÓ dos clientes da página, pela mesma view, como a ficha
  let raw: RawRow[] = [];
  if (page.length) {
    const ids = page.map((r) => r.id);
    const detail = await q.$queryRaw<RawRow[]>`${base(now, ids)} SELECT ${LIST_COLS} FROM x`;
    const byId = new Map(detail.map((r) => [r.id, r]));
    raw = ids.map((id) => byId.get(id)).filter((r): r is RawRow => !!r);
  }
  const rows: CustomerRow[] = raw.map((r) => ({
    id: r.id, name: r.name, companyName: r.company_name, email: r.email, phone: r.phone, document: maskDocument(r.document), company: !!r.company,
    city: r.city, uf: r.uf, hasAccount: !r.is_guest, situation: situationOf(r), createdAt: r.created_at, lastSeenAt: r.last_seen_at,
    paidOrders: Number(r.paid_orders), paidCents: Number(r.paid_cents), lastPaidAt: r.last_paid_at,
  }));
  return { rows, total, page: f.page, pageSize: f.pageSize, sort: f.sort, dir: f.dir };
}

/** Uma leitura só da view de vendas: um pedido pago por linha (cliente, estado de entrega, valor); números por cliente e por estado saem daqui. */
const LINES = Prisma.sql`lines AS MATERIALIZED (
      SELECT o.customer_id, l.order_ref, upper(o.shipping_address->>'state') AS st, SUM(l.revenue_cents)::bigint AS cents, MIN(l.ordered_at) AS at
        FROM v_sale_lines_profit l JOIN orders o ON o.id = l.order_ref WHERE l.channel_code = 'site' GROUP BY o.customer_id, l.order_ref, upper(o.shipping_address->>'state')
    ),`;

const MONTHS = 6;
async function readOverview(q: Q, now: Date): Promise<CustomersOverview> {
  const [o] = await q.$queryRaw<(Record<string, bigint | null> & { states: { uf: string; s: number }[] })[]>`${base(now, undefined, { paid: "lines", city: false, seen: true, pre: LINES })}
    SELECT COUNT(*) FILTER (WHERE NOT is_guest) AS accounts,
           COUNT(*) FILTER (WHERE NOT is_guest AND logged_in) AS logged_in,
           COUNT(*) FILTER (WHERE NOT is_guest AND created_at >= ${now}::timestamptz - interval '30 days') AS new30,
           COUNT(*) FILTER (WHERE NOT is_guest AND created_at < ${now}::timestamptz - interval '30 days' AND created_at >= ${now}::timestamptz - interval '60 days') AS prev30,
           COUNT(*) FILTER (WHERE NOT is_guest AND email_verified_at IS NULL) AS unconfirmed,
           COUNT(*) FILTER (WHERE gone) AS gone,
           COUNT(*) FILTER (WHERE paid_orders > 0) AS buyers,
           COUNT(*) FILTER (WHERE paid_orders > 1) AS repeat_buyers,
           COALESCE(SUM(paid_orders), 0)::bigint AS paid_orders, COALESCE(SUM(paid_cents), 0)::bigint AS paid_cents,
           -- estado = o do endereço de ENTREGA de cada pedido pago (um cliente pode comprar para mais de um estado)
           (SELECT COALESCE(jsonb_agg(jsonb_build_object('uf', t.uf, 's', t.s) ORDER BY t.s DESC, t.uf), '[]'::jsonb)
              FROM (SELECT l.st AS uf, SUM(l.cents)::bigint AS s FROM lines l JOIN customers c ON c.id = l.customer_id
                     WHERE c.deleted_at IS NULL AND COALESCE(l.st, '') <> '' GROUP BY l.st HAVING SUM(l.cents) > 0 ORDER BY 2 DESC, 1 LIMIT 5) t) AS states
      FROM x`;
  const months = await q.$queryRaw<{ m: string; n: bigint }[]>`${base(now, undefined, { paid: "none", city: false, seen: false })}
    SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM') AS m, COUNT(*)::bigint AS n
      FROM x WHERE NOT is_guest
       AND created_at >= (date_trunc('month', ${now}::timestamptz AT TIME ZONE 'America/Sao_Paulo') - make_interval(months => ${MONTHS - 1}::int)) AT TIME ZONE 'America/Sao_Paulo'
     GROUP BY 1`;
  const byMonth = new Map(months.map((r) => [r.m, Number(r.n)]));
  const sp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(now).slice(0, 7);
  const [y, m] = sp.split("-").map(Number) as [number, number];
  const newAccountsByMonth = Array.from({ length: MONTHS }, (_, k) => {
    const d = new Date(Date.UTC(y, m - 1 - (MONTHS - 1 - k), 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return { month: key, count: byMonth.get(key) ?? 0 };
  });
  const N = (k: string) => Number(o?.[k] ?? 0);
  return {
    accounts: N("accounts"), loggedIn: N("logged_in"), newAccounts30: N("new30"), newAccountsPrev30: N("prev30"), unconfirmed: N("unconfirmed"),
    gone: N("gone"), buyers: N("buyers"), repeatBuyers: N("repeat_buyers"), paidOrders: N("paid_orders"), paidCents: N("paid_cents"),
    avgOrderCents: N("paid_orders") > 0 ? Math.round(N("paid_cents") / N("paid_orders")) : null,
    newAccountsByMonth, topStates: (o?.states ?? []).map((s) => ({ uf: s.uf, paidCents: Number(s.s) })),
  };
}

/** Números do topo guardados por pouco tempo (LISTA_CLIENTES_RAPIDA.md). `CUSTOMERS_OVERVIEW_CACHE_MS=0` desliga (testes e volta sem código). */
const OVERVIEW_CACHE_DEFAULT_MS = 60_000;
let shared: { ms: number; cache: SwrCache<CustomersOverview> } | null = null;
function defaultOverviewCache(): SwrCache<CustomersOverview> | null {
  const raw = process.env.CUSTOMERS_OVERVIEW_CACHE_MS;
  const ms = raw === undefined || raw === "" ? OVERVIEW_CACHE_DEFAULT_MS : Number(raw);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  if (!shared || shared.ms !== ms) {
    shared = { ms, cache: createSwrCache<CustomersOverview>({ ttlMs: ms, maxStaleMs: Math.max(10 * 60_000, ms * 10),
      onError: (e) => console.error(JSON.stringify({ level: "error", event: "customers.overview.refresh_failed", note: "números do topo mantidos; nova tentativa depois", message: e instanceof Error ? e.message : String(e) })) }) };
  }
  return shared.cache;
}

/** Leitura SÓ LEITURA e sem JIT: a estimativa de custo das subconsultas por cliente liga a compilação JIT do Postgres, que custava ~1,3 s por consulta
 *  (EXPLAIN em docs/evidence/r223-clientes/explain.log). `SET LOCAL` vale só na transação. */
const FAST_MS = 30_000, WHOLE_STORE_MS = 180_000;   // somar a loja inteira (números do topo; ordem/filtro por compra) cresce com os pedidos: limite maior, só nessas leituras
const readOnly = async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>, timeout = FAST_MS) => db.$transaction(async (tx) => {
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await tx.$executeRaw`SET LOCAL jit = off`;
  return work(tx);
}, { timeout });

/**
 * Abre a tela: permissão → registro no histórico (sem o texto buscado) → leitura. `deps.audit` existe só para o teste provar que a
 * falha do registro impede a lista. Os números do topo vêm do guardador (`deps.overviewCache`; padrão: o da memória do servidor, se ligado)
 * só quando `now` não é dado: com `now` explícito (testes) tudo é lido na hora, numa transação só, como antes.
 */
export async function openCustomersPanel(user: SessionUser, raw: unknown, now?: Date, deps: { audit?: typeof auditLog; overviewCache?: SwrCache<CustomersOverview> | null } = {}) {
  requirePermission(user, PERM);
  const f = customerListQuery.parse(raw ?? {});
  const filters = FILTER_KEYS.filter((k) => f[k] !== undefined);
  await (deps.audit ?? auditLog)({ actorType: "user", actorId: user.id, action: "customers.list.viewed", entityType: "customer", entityId: null,
    after: { filters, search: !!f.q, sort: f.sort, dir: f.dir, page: f.page } });
  const cache = deps.overviewCache === undefined ? defaultOverviewCache() : deps.overviewCache;
  if (cache && now === undefined) {
    const [overview, list] = await Promise.all([
      cache.get(() => readOnly((tx) => readOverview(tx, new Date()), WHOLE_STORE_MS)),
      readOnly((tx) => readList(tx, f, new Date()), needsPaid(f) ? WHOLE_STORE_MS : FAST_MS),
    ]);
    return { overview, list, filters: f };
  }
  const at = now ?? new Date();
  const [overview, list] = await readOnly(async (tx) => [await readOverview(tx, at), await readList(tx, f, at)] as const, WHOLE_STORE_MS);
  return { overview, list, filters: f };
}
