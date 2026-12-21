/**
 * Painel › Parceiros (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §5). Criar, editar, pausar/reativar e o resumo por período.
 * Permissão `coupons.write` (o parceiro é um desconto: a mesma régua dos cupons). O código do aplicativo fica na server action, ANTES daqui.
 * Nunca apaga parceiro: os pedidos apontam para ele (marca de origem).
 *
 * O desconto (%, ativo/pausado e datas) mora no CUPOM do parceiro e só é escrito por `coupons-admin.service` (único escritor de cupons).
 * Concorrência: trava a linha do parceiro e a do cupom (`FOR NO KEY UPDATE`, a mesma trava do checkout — R-147) e confere a "foto" que a
 * tela mostrou (duas abas: a segunda é recusada). Clique duplo em "Criar" esbarra no apelido único.
 */
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { PAID_ORDER_STATUSES } from "@/modules/coupons/coupons.service";
import { createPartnerCoupon, lockPartnerCoupon, writePartnerCoupon } from "@/modules/coupons/coupons-admin.service";
import { partnerFingerprint, partnerState, parsePartnerForm, type PartnerDraft } from "./partner-rules";
import { displaySnapshot, storedDisplay, withDisplay, withLogo, type PartnerLogo } from "./partner-display";

const PERM = "coupons.write" as const;
const STALE = "Este parceiro mudou desde que você abriu a tela (outra aba ou outra pessoa). Recarregue a página e confira antes de salvar.";
const SLUG_TAKEN = "Já existe um parceiro com este apelido de link. Escolha outro (ex.: rgbtech2) ou abra o existente na lista.";
const uuid = (id: string) => { if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundError("Parceiro"); return id; };
type Tx = Prisma.TransactionClient;

const SELECT = { id: true, slug: true, name: true, cookieDays: true, notifyEnabled: true, notifyEmail: true, display: true, couponId: true, createdAt: true,
  coupon: { select: { value: true, isActive: true, startsAt: true, endsAt: true } } } as const;
type Row = Prisma.PartnerGetPayload<{ select: typeof SELECT }>;

function view(p: Row, now: Date) {
  const { logo, ...look } = storedDisplay(p.display);
  const flat = { name: p.name, slug: p.slug, cookieDays: p.cookieDays, notifyEnabled: p.notifyEnabled, notifyEmail: p.notifyEmail, percent: p.coupon.value,
    isActive: p.coupon.isActive, startsAt: p.coupon.startsAt, endsAt: p.coupon.endsAt, ...look };
  return { id: p.id, couponId: p.couponId, createdAt: p.createdAt, ...flat, logo, state: partnerState(flat, now), fingerprint: partnerFingerprint(flat) };
}
export type PartnerPanelView = ReturnType<typeof view>;

/** O que a auditoria guarda do parceiro (o %, as datas e o ativo têm o histórico do cupom). Textos, cor e opções da logo entram (PR 2). */
const snapshot = (d: Omit<PartnerDraft, "percent" | "startsAt" | "endsAt">) => ({ name: d.name, slug: d.slug, cookieDays: d.cookieDays, notifyEnabled: d.notifyEnabled, notifyEmail: d.notifyEmail, ...displaySnapshot(d) });

async function lockPartner(tx: Tx, id: string): Promise<Row> {
  await tx.$queryRaw`SELECT id FROM partners WHERE id = ${uuid(id)}::uuid FOR NO KEY UPDATE`;
  const p = await tx.partner.findUnique({ where: { id }, select: SELECT });
  if (!p) throw new NotFoundError("Parceiro");
  return p;
}

const slugClash = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** Criar: o cupom do parceiro (código interno) + o parceiro, numa transação. `isActive` vem do formulário (ligado por padrão). */
export async function createPartner(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, PERM);
  const d = parsePartnerForm(raw, now);
  const isActive = (raw as Record<string, unknown> | null)?.isActive !== false;
  try {
    return await db.$transaction(async (tx) => {
      if (await tx.partner.findUnique({ where: { slug: d.slug }, select: { id: true } })) throw new ValidationError(SLUG_TAKEN, "slug");
      const coupon = await createPartnerCoupon(tx, user, { percent: d.percent, isActive, startsAt: d.startsAt, endsAt: d.endsAt });
      const p = await tx.partner.create({ data: { slug: d.slug, name: d.name, cookieDays: d.cookieDays, notifyEnabled: d.notifyEnabled, notifyEmail: d.notifyEmail,
        display: withDisplay({}, d) as Prisma.InputJsonValue, couponId: coupon.id } });
      await audit({ actorType: "user", actorId: user.id, action: "partner.created", entityType: "partner", entityId: p.id,
        after: { ...snapshot(d), percent: d.percent, isActive, startsAt: d.startsAt?.toISOString() ?? null, endsAt: d.endsAt?.toISOString() ?? null } }, tx);
      return p;
    });
  } catch (e) {
    if (slugClash(e)) throw new ValidationError(SLUG_TAKEN, "slug");
    throw e;
  }
}

/** Editar tudo menos o ativo/pausado (isso é Pausar/Reativar). Pedidos já feitos não mudam: a marca e o desconto deles estão congelados. */
export async function updatePartner(user: SessionUser, id: string, raw: unknown, seen: string, now = new Date()) {
  requirePermission(user, PERM);
  try {
    return await db.$transaction(async (tx) => {
      const before = await lockPartner(tx, id);
      await lockPartnerCoupon(tx, before.couponId);
      const d = parsePartnerForm(raw, now, { keepEndsAt: before.coupon.endsAt });
      const b = view(before, now);
      if (b.fingerprint !== seen) throw new ConflictError(STALE, "version");
      if (d.slug !== before.slug && (await tx.partner.findUnique({ where: { slug: d.slug }, select: { id: true } }))) throw new ValidationError(SLUG_TAKEN, "slug");
      await writePartnerCoupon(tx, user, before.couponId, { percent: d.percent, startsAt: d.startsAt, endsAt: d.endsAt });
      const p = await tx.partner.update({ where: { id }, data: { slug: d.slug, name: d.name, cookieDays: d.cookieDays, notifyEnabled: d.notifyEnabled, notifyEmail: d.notifyEmail,
        display: withDisplay(before.display, d) as Prisma.InputJsonValue } });
      const changed = JSON.stringify(snapshot(b)) !== JSON.stringify(snapshot(d));
      if (changed) await audit({ actorType: "user", actorId: user.id, action: "partner.updated", entityType: "partner", entityId: id, before: snapshot(b), after: snapshot(d) }, tx);
      return p;
    });
  } catch (e) {
    if (slugClash(e)) throw new ValidationError(SLUG_TAKEN, "slug");
    throw e;
  }
}

/**
 * Pausar (o desconto, a faixa e a marca somem na hora — inclusive para quem já clicou) ou reativar (a action pede o código antes).
 * PAUSAR vence sempre (é o freio: só tira desconto). Reativar confere a foto: volta a dar desconto com as regras que a pessoa VIU.
 * Idempotente: já no estado → nada (clique duplo não grava nem audita de novo).
 */
export async function setPartnerActive(user: SessionUser, id: string, active: boolean, seen: string, now = new Date()) {
  requirePermission(user, PERM);
  return db.$transaction(async (tx) => {
    const before = await lockPartner(tx, id);
    if (before.coupon.isActive === active) return before;
    if (active && view(before, now).fingerprint !== seen) throw new ConflictError(STALE, "version");
    await writePartnerCoupon(tx, user, before.couponId, { isActive: active });
    await audit({ actorType: "user", actorId: user.id, action: active ? "partner.resumed" : "partner.paused", entityType: "partner", entityId: id,
      before: { isActive: before.coupon.isActive }, after: { isActive: active } }, tx);
    return before;
  });
}

/**
 * Logo do parceiro (PR 2, §14): grava ou tira SÓ a chave `logo` de `display`, sob a trava da linha (o formulário, que grava as outras chaves,
 * espera). Quem chama é a rota de envio (depois de conferir o arquivo e guardar no armazenamento) e o "Tirar logo". Sem código do aplicativo,
 * como a foto de produto: não dá desconto. Mesma logo = nada (sem auditoria repetida). Devolve a logo anterior (para quem quiser limpar).
 */
export async function setPartnerLogo(user: SessionUser, id: string, logo: PartnerLogo | null) {
  requirePermission(user, PERM);
  return db.$transaction(async (tx) => {
    const before = await lockPartner(tx, id);
    const old = storedDisplay(before.display).logo;
    if ((old?.url ?? null) === (logo?.url ?? null)) return { previous: old };
    await tx.partner.update({ where: { id }, data: { display: withLogo(before.display, logo) as Prisma.InputJsonValue } });
    await audit({ actorType: "user", actorId: user.id, action: logo ? "partner.logo.updated" : "partner.logo.removed", entityType: "partner", entityId: id,
      before: { logo: old?.url ?? null }, after: { logo: logo?.url ?? null } }, tx);
    return { previous: old };
  });
}

export type PartnerSummary = { paidOrders: number; soldCents: number; partnerDiscountCents: number; withCouponOrders: number; pendingOrders: number };
const EMPTY: PartnerSummary = { paidOrders: 0, soldCents: 0, partnerDiscountCents: 0, withCouponOrders: 0, pendingOrders: 0 };

/**
 * Resumo por parceiro no período (pela data do PAGAMENTO; pedido cancelado ou estornado não conta como venda): pedidos pagos, total vendido
 * (o que o cliente pagou, frete incluso), desconto do parceiro concedido (só pedidos em que o desconto foi o dele), pedidos em que o cliente
 * usou outro cupom no lugar, e quantos aguardam pagamento (criados no período). Uma consulta só.
 */
export async function partnerSummaries(ids: string[], from: Date, to: Date): Promise<Map<string, PartnerSummary>> {
  const out = new Map<string, PartnerSummary>();
  if (!ids.length) return out;
  const paid = Prisma.join(PAID_ORDER_STATUSES.map((s) => Prisma.sql`${s}`));
  const rows = await db.$queryRaw<{ partner_id: string; paid: number; sold: bigint; discount: bigint; with_coupon: number; pending: number }[]>`
    SELECT o.partner_id::text AS partner_id,
      count(*) FILTER (WHERE o.status::text IN (${paid}) AND o.paid_at >= ${from} AND o.paid_at < ${to})::int AS paid,
      coalesce(sum(o.total_cents) FILTER (WHERE o.status::text IN (${paid}) AND o.paid_at >= ${from} AND o.paid_at < ${to}), 0)::bigint AS sold,
      coalesce(sum(o.discount_cents) FILTER (WHERE o.status::text IN (${paid}) AND o.paid_at >= ${from} AND o.paid_at < ${to} AND o.partner_discount), 0)::bigint AS discount,
      count(*) FILTER (WHERE o.status::text IN (${paid}) AND o.paid_at >= ${from} AND o.paid_at < ${to} AND NOT o.partner_discount AND o.coupon_code IS NOT NULL)::int AS with_coupon,
      count(*) FILTER (WHERE o.status::text = 'awaiting_payment' AND o.placed_at >= ${from} AND o.placed_at < ${to})::int AS pending
    FROM orders o
    WHERE o.partner_id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))})
    GROUP BY o.partner_id`;
  for (const r of rows) out.set(r.partner_id, { paidOrders: r.paid, soldCents: Number(r.sold), partnerDiscountCents: Number(r.discount), withCouponOrders: r.with_coupon, pendingOrders: r.pending });
  return out;
}

export async function listPartnersForPanel(user: SessionUser, period: { from: Date; to: Date }, now = new Date()) {
  requirePermission(user, PERM);
  const ps = await db.partner.findMany({ select: SELECT, orderBy: { name: "asc" } });
  const sums = await partnerSummaries(ps.map((p) => p.id), period.from, period.to);
  return ps.map((p) => ({ ...view(p, now), summary: sums.get(p.id) ?? EMPTY }));
}

const HIST_ACTIONS = ["partner.created", "partner.updated", "partner.paused", "partner.resumed", "partner.logo.updated", "partner.logo.removed"];

export async function getPartnerForPanel(user: SessionUser, id: string, period: { from: Date; to: Date }, now = new Date()) {
  requirePermission(user, PERM);
  const p = await db.partner.findUnique({ where: { id: uuid(id) }, select: SELECT });
  if (!p) throw new NotFoundError("Parceiro");
  const summary = (await partnerSummaries([p.id], period.from, period.to)).get(p.id) ?? EMPTY;
  const orders = await db.order.findMany({ where: { partnerId: p.id }, orderBy: { placedAt: "desc" }, take: 30,
    select: { id: true, number: true, status: true, placedAt: true, discountCents: true, totalCents: true, partnerDiscount: true, couponCode: true } });
  const history = await db.auditLog.findMany({ where: { OR: [{ entityType: "partner", entityId: p.id, action: { in: HIST_ACTIONS } }, { entityType: "coupon", entityId: p.couponId }] },
    orderBy: { createdAt: "desc" }, take: 50, select: { action: true, actorId: true, createdAt: true, entityType: true } });
  const names = new Map((await db.user.findMany({ where: { id: { in: history.map((h) => h.actorId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return { ...view(p, now), summary, orders: orders.map((o) => ({ ...o, couponCode: o.partnerDiscount ? null : o.couponCode })),
    history: history.map((h) => ({ ...h, actorName: h.actorId ? names.get(h.actorId) ?? "—" : "Sistema" })) };
}

/** Opções do filtro "parceiro" em Pedidos. */
export async function partnerOptions(user: SessionUser) {
  requirePermission(user, "orders.read");
  return db.partner.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } });
}
