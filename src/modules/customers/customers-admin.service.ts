/**
 * Painel › Clientes, PR A (docs/05-seguranca/R-223_TELA_CLIENTES.md): visão geral e lista. SÓ LEITURA e só a Administração
 * (`customers.overview`). Regras (§2 do documento):
 * - dinheiro só pela view `v_sale_lines_profit` do Financeiro (canal site; só pedido pago; estorno confirmado descontado);
 * - `deleted_at IS NULL` em toda consulta; visitante (`is_guest`) só entra se fez pedido;
 * - documento sai mascarado; sem IP, cartão, senha ou endereço completo;
 * - abrir grava `customers.list.viewed` ANTES de ler (sem o texto buscado). Falhou o registro → erro, nada é lido.
 * Busca, filtros, ordenação e páginas são feitos no banco, com SQL parametrizado e listas fechadas (Zod).
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { audit as auditLog } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { maskDocument } from "@/modules/privacy/privacy-export.service";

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
export const salesOf = (customerId: string) => Prisma.sql`(SELECT s.* FROM orders mine
  CROSS JOIN LATERAL (SELECT * FROM v_sale_lines_profit v WHERE v.order_ref = mine.id OFFSET 0) s WHERE mine.customer_id = ${customerId}::uuid)`;

/** Base: um cliente por linha, com o que a lista, os números e a ficha usam. `now` vem de fora (testes e fuso); `only` = um cliente (ficha). */
export function base(now: Date, only?: string) {
  const one = (column: Prisma.Sql) => (only ? Prisma.sql`AND ${column} = ${only}::uuid` : Prisma.empty);
  return Prisma.sql`
    WITH paid AS (
      SELECT o.customer_id, COUNT(DISTINCT l.order_ref)::int AS paid_orders, COALESCE(SUM(l.revenue_cents), 0)::bigint AS paid_cents,
             MAX(l.ordered_at) AS last_paid_at, MIN(l.ordered_at) AS first_paid_at
        FROM ${only ? salesOf(only) : Prisma.sql`v_sale_lines_profit`} l JOIN orders o ON o.id = l.order_ref
       WHERE l.channel_code = 'site' GROUP BY o.customer_id
    ), b AS (
      SELECT c.id, c.name, c.company_name, c.email, c.phone, c.document, c.document_type, p.first_paid_at, c.is_guest, c.email_verified_at, c.created_at,
             (c.document_type = 'cnpj' OR c.company_name IS NOT NULL) AS company,
             COALESCE(p.paid_orders, 0) AS paid_orders, COALESCE(p.paid_cents, 0)::bigint AS paid_cents, p.last_paid_at,
             s.last_seen_at, (s.customer_id IS NOT NULL) AS logged_in,
             COALESCE(ad.city, oa.city) AS city, upper(COALESCE(ad.uf, oa.uf)) AS uf
        FROM customers c
        LEFT JOIN paid p ON p.customer_id = c.id
        LEFT JOIN (SELECT customer_id, MAX(last_seen_at) AS last_seen_at FROM customer_sessions WHERE TRUE ${one(Prisma.sql`customer_id`)} GROUP BY customer_id) s ON s.customer_id = c.id
        LEFT JOIN LATERAL (SELECT a.city, a.state AS uf FROM addresses a WHERE a.customer_id = c.id ORDER BY a.is_default DESC, a.id LIMIT 1) ad ON TRUE
        LEFT JOIN LATERAL (SELECT o.shipping_address->>'city' AS city, o.shipping_address->>'state' AS uf FROM orders o
                            WHERE o.customer_id = c.id AND o.status IN ('paid','preparing','shipped','delivered') ORDER BY o.placed_at DESC LIMIT 1) oa ON TRUE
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
async function readList(q: Q, f: CustomerListQuery, now: Date) {
  const w = where(f, now);
  const [{ n }] = await q.$queryRaw<{ n: bigint }[]>`${base(now)} SELECT COUNT(*)::bigint AS n FROM x ${w}`;
  const total = Number(n);
  const dir = f.dir === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  // desempate por id no MESMO sentido: ordem total e estável entre páginas (NULLS LAST para colunas que podem faltar)
  const raw = await q.$queryRaw<RawRow[]>`${base(now)}
    SELECT x.id, x.name, x.company_name, x.email, x.phone, x.document, x.company, x.city, x.uf, x.is_guest, x.email_verified_at, x.created_at,
           x.last_seen_at, x.paid_orders, x.paid_cents, x.last_paid_at, x.gone
      FROM x ${w}
     ORDER BY ${SORT_SQL[f.sort]} ${dir} NULLS LAST, x.id ${dir}
     LIMIT ${f.pageSize} OFFSET ${(f.page - 1) * f.pageSize}`;
  const rows: CustomerRow[] = raw.map((r) => ({
    id: r.id, name: r.name, companyName: r.company_name, email: r.email, phone: r.phone, document: maskDocument(r.document), company: !!r.company,
    city: r.city, uf: r.uf, hasAccount: !r.is_guest, situation: situationOf(r), createdAt: r.created_at, lastSeenAt: r.last_seen_at,
    paidOrders: Number(r.paid_orders), paidCents: Number(r.paid_cents), lastPaidAt: r.last_paid_at,
  }));
  return { rows, total, page: f.page, pageSize: f.pageSize, sort: f.sort, dir: f.dir };
}

const MONTHS = 6;
async function readOverview(q: Q, now: Date): Promise<CustomersOverview> {
  const [o] = await q.$queryRaw<Record<string, bigint | null>[]>`${base(now)}
    SELECT COUNT(*) FILTER (WHERE NOT is_guest) AS accounts,
           COUNT(*) FILTER (WHERE NOT is_guest AND logged_in) AS logged_in,
           COUNT(*) FILTER (WHERE NOT is_guest AND created_at >= ${now}::timestamptz - interval '30 days') AS new30,
           COUNT(*) FILTER (WHERE NOT is_guest AND created_at < ${now}::timestamptz - interval '30 days' AND created_at >= ${now}::timestamptz - interval '60 days') AS prev30,
           COUNT(*) FILTER (WHERE NOT is_guest AND email_verified_at IS NULL) AS unconfirmed,
           COUNT(*) FILTER (WHERE gone) AS gone,
           COUNT(*) FILTER (WHERE paid_orders > 0) AS buyers,
           COUNT(*) FILTER (WHERE paid_orders > 1) AS repeat_buyers,
           COALESCE(SUM(paid_orders), 0)::bigint AS paid_orders, COALESCE(SUM(paid_cents), 0)::bigint AS paid_cents
      FROM x`;
  const months = await q.$queryRaw<{ m: string; n: bigint }[]>`${base(now)}
    SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM') AS m, COUNT(*)::bigint AS n
      FROM x WHERE NOT is_guest
       AND created_at >= (date_trunc('month', ${now}::timestamptz AT TIME ZONE 'America/Sao_Paulo') - make_interval(months => ${MONTHS - 1}::int)) AT TIME ZONE 'America/Sao_Paulo'
     GROUP BY 1`;
  // estado = o do endereço de ENTREGA de cada pedido pago (um cliente pode comprar para mais de um estado)
  const states = await q.$queryRaw<{ uf: string; s: bigint }[]>`
    SELECT upper(o.shipping_address->>'state') AS uf, SUM(l.revenue_cents)::bigint AS s
      FROM v_sale_lines_profit l JOIN orders o ON o.id = l.order_ref JOIN customers c ON c.id = o.customer_id
     WHERE l.channel_code = 'site' AND c.deleted_at IS NULL AND COALESCE(o.shipping_address->>'state', '') <> ''
     GROUP BY 1 HAVING SUM(l.revenue_cents) > 0 ORDER BY 2 DESC, 1 LIMIT 5`;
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
    newAccountsByMonth, topStates: states.map((s) => ({ uf: s.uf, paidCents: Number(s.s) })),
  };
}

/**
 * Abre a tela: permissão → registro no histórico (sem o texto buscado) → leitura. `deps.audit` existe só para o teste provar que a
 * falha do registro impede a lista.
 */
export async function openCustomersPanel(user: SessionUser, raw: unknown, now = new Date(), deps: { audit: typeof auditLog } = { audit: auditLog }) {
  requirePermission(user, PERM);
  const f = customerListQuery.parse(raw ?? {});
  const filters = FILTER_KEYS.filter((k) => f[k] !== undefined);
  await deps.audit({ actorType: "user", actorId: user.id, action: "customers.list.viewed", entityType: "customer", entityId: null,
    after: { filters, search: !!f.q, sort: f.sort, dir: f.dir, page: f.page } });
  // leitura numa transação SÓ LEITURA e sem JIT: a estimativa de custo das subconsultas por cliente liga a compilação JIT do Postgres, que
  // custava ~1,3 s por consulta numa base de 50 mil clientes (EXPLAIN em docs/evidence/r223-clientes/explain.log). `SET LOCAL` vale só aqui.
  const [overview, list] = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SET LOCAL jit = off`;
    return [await readOverview(tx, now), await readList(tx, f, now)] as const;
  }, { timeout: 30_000 });
  return { overview, list, filters: f };
}
