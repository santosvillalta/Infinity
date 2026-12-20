/**
 * Painel › Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md). Criar, editar, pausar/reativar e ver os usos. Permissão PRÓPRIA
 * (`coupons.write`, só o Administrador); a reautenticação (código do aplicativo) fica na server action, ANTES daqui. Nunca apaga
 * cupom: pedido e auditoria apontam para ele. A regra do desconto continua SÓ em `validateCoupon` (coupons.service.ts).
 *
 * Concorrência: toda escrita trava a linha do cupom (`FOR NO KEY UPDATE`, a mesma trava do checkout — R-147) e confere a "foto" que
 * a tela mostrou (duas abas: a segunda é recusada). Clique duplo em "Criar" esbarra no código único.
 */
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { PAID_ORDER_STATUSES } from "./coupons.service";
import { checkoutConfig } from "@config/checkout";
import { couponFingerprint, couponState, parseCouponForm, type CouponDraft } from "./coupon-rules";
import { randomBytes } from "node:crypto";
import { couponsConfig } from "@config/coupons";
import { partnersConfig } from "@config/partners";

const PERM = "coupons.write" as const;
const STALE = "Este cupom mudou desde que você abriu a tela (outra aba ou outra pessoa). Recarregue a página e confira antes de salvar.";
const uuid = (id: string) => { if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundError("Cupom"); return id; };
const snapshot = (c: CouponDraft & { isActive: boolean }) => ({ code: c.code, type: c.type, value: c.value, minSubtotalCents: c.minSubtotalCents, maxUses: c.maxUses,
  maxUsesPerCustomer: c.maxUsesPerCustomer, startsAt: c.startsAt?.toISOString() ?? null, endsAt: c.endsAt?.toISOString() ?? null, isActive: c.isActive });

type Tx = Prisma.TransactionClient;
async function lockById(tx: Tx, id: string, kind: "coupon" | "partner" = "coupon") {
  await tx.$queryRaw`SELECT id FROM coupons WHERE id = ${uuid(id)}::uuid FOR NO KEY UPDATE`;
  const c = await tx.coupon.findUnique({ where: { id }, include: { partner: { select: { id: true } } } });
  if (!c) throw new NotFoundError("Cupom");
  // Arq 51: o cupom de um parceiro só muda pela tela Parceiros (o % e o pausar ficam junto do link); e a tela de parceiros só mexe nele
  if (kind === "coupon" && c.partner) throw new ValidationError(PARTNER_COUPON, "code");
  if (kind === "partner" && !c.partner) throw new NotFoundError("Cupom do parceiro");
  const { partner: _partner, ...coupon } = c;
  return coupon;
}
const PARTNER_COUPON = "Este é o desconto de um parceiro (link). Mude o desconto ou pause em Painel › Parceiros.";

/** Criar. `isActive` vem do formulário (ligado por padrão). */
export async function createCoupon(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, PERM);
  const d = parseCouponForm(raw, now);
  const isActive = (raw as Record<string, unknown> | null)?.isActive !== false;
  try {
    return await db.$transaction(async (tx) => {
      // sem diferença de maiúscula/minúscula: o código é gravado em maiúsculas; confere também linhas antigas fora do padrão
      // (igualdade sobre upper(), nunca ILIKE: sem curinga — skill infinity-secure-change)
      const clash = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM coupons WHERE upper(code) = ${d.code} LIMIT 1`;
      if (clash.length) throw new ValidationError("Já existe um cupom com este código. Abra-o na lista para editar ou reativar.", "code");
      const c = await tx.coupon.create({ data: { ...d, isActive } });
      await audit({ actorType: "user", actorId: user.id, action: "coupon.created", entityType: "coupon", entityId: c.id, after: snapshot({ ...d, isActive }) }, tx);
      return c;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ValidationError("Já existe um cupom com este código. Abra-o na lista para editar ou reativar.", "code");
    throw e;
  }
}

/** Editar: o código nunca muda; o tipo só muda enquanto nenhum pedido usou; ligar/desligar é Pausar/Reativar. */
export async function updateCoupon(user: SessionUser, id: string, raw: unknown, seen: string, now = new Date()) {
  requirePermission(user, PERM);
  return db.$transaction(async (tx) => {
    const before = await lockById(tx, id);
    // r221 (B-2): fim que a pessoa NÃO mexeu (cupom já vencido) não obriga a escolher outro
    const d = parseCouponForm(raw, now, { keepEndsAt: before.endsAt });
    if (couponFingerprint(before) !== seen) throw new ConflictError(STALE, "version");
    if (d.code !== before.code) throw new ValidationError("O código de um cupom não muda (clientes e pedidos já o conhecem). Para outro código, crie um cupom novo.", "code");
    if (d.type !== before.type && (await tx.couponRedemption.count({ where: { couponId: id } })) > 0)
      throw new ValidationError("Este cupom já foi usado em pedidos: o tipo não muda. Pause-o e crie um cupom novo com o outro tipo.", "type");
    const c = await tx.coupon.update({ where: { id }, data: { type: d.type, value: d.value, minSubtotalCents: d.minSubtotalCents, maxUses: d.maxUses, maxUsesPerCustomer: d.maxUsesPerCustomer, startsAt: d.startsAt, endsAt: d.endsAt } });
    await audit({ actorType: "user", actorId: user.id, action: "coupon.updated", entityType: "coupon", entityId: id, before: snapshot(before), after: snapshot(c) }, tx);
    return c;
  });
}

/** Pausar (some do carrinho na hora) ou reativar (a action pede o código do aplicativo antes). Idempotente: já no estado → nada. */
export async function setCouponActive(user: SessionUser, id: string, active: boolean, seen: string) {
  requirePermission(user, PERM);
  return db.$transaction(async (tx) => {
    const before = await lockById(tx, id);
    if (before.isActive === active) return before;                     // clique duplo: o 2º não grava nem audita de novo
    // r221 (B-1): PAUSAR é o freio de emergência — vence sempre (só tira desconto). Reativar confere a foto: volta a dar desconto
    // com as regras que a pessoa VIU.
    if (active && couponFingerprint(before) !== seen) throw new ConflictError(STALE, "version");
    const c = await tx.coupon.update({ where: { id }, data: { isActive: active } });
    await audit({ actorType: "user", actorId: user.id, action: active ? "coupon.resumed" : "coupon.paused", entityType: "coupon", entityId: id, before: { isActive: before.isActive }, after: { isActive: active } }, tx);
    return c;
  });
}

export type CouponUsage = { paidOrders: number; paidDiscountCents: number; pendingOrders: number; cancelledOrders: number; heldUses: number };
const EMPTY: CouponUsage = { paidOrders: 0, paidDiscountCents: 0, pendingOrders: 0, cancelledOrders: 0, heldUses: 0 };

/**
 * Usos por cupom, numa consulta só (r221, B-5: antes era 1 contagem por cupom): pedidos pagos e desconto concedido neles; aguardando
 * pagamento; cancelados/estornados; vagas ocupadas do limite total (R-213 — a MESMA régua de `heldUseWhere`: pago, ou aguardando
 * pagamento com reserva `active` ou criado há menos do TTL; o teste `r213` confere as duas pelo mesmo cenário).
 */
async function usageOf(ids: string[], now: Date): Promise<Map<string, CouponUsage>> {
  const out = new Map<string, CouponUsage>();
  if (!ids.length) return out;
  const paid = Prisma.join(PAID_ORDER_STATUSES.map((s) => Prisma.sql`${s}`));
  const ttlCutoff = new Date(now.getTime() - checkoutConfig.reservationTtlMinutes * 60_000);
  const rows = await db.$queryRaw<{ coupon_id: string; paid: number; discount: number; pending: number; cancelled: number; held: number }[]>`
    SELECT cr.coupon_id::text AS coupon_id,
      count(*) FILTER (WHERE o.status::text IN (${paid}))::int AS paid,
      coalesce(sum(o.discount_cents) FILTER (WHERE o.status::text IN (${paid})), 0)::int AS discount,
      count(*) FILTER (WHERE o.status::text = 'awaiting_payment')::int AS pending,
      count(*) FILTER (WHERE o.status::text IN ('cancelled', 'refunded'))::int AS cancelled,
      count(*) FILTER (WHERE o.status::text IN (${paid}) OR (o.status::text = 'awaiting_payment' AND (o.created_at > ${ttlCutoff}
        OR EXISTS (SELECT 1 FROM stock_reservations r WHERE r.order_id = o.id AND r.status::text = 'active'))))::int AS held
    FROM coupon_redemptions cr JOIN orders o ON o.id = cr.order_id
    WHERE cr.coupon_id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))})
    GROUP BY cr.coupon_id`;
  for (const r of rows) out.set(r.coupon_id, { paidOrders: r.paid, paidDiscountCents: r.discount, pendingOrders: r.pending, cancelledOrders: r.cancelled, heldUses: r.held });
  return out;
}

export async function listCouponsForPanel(user: SessionUser, now = new Date()) {
  requirePermission(user, PERM);
  const cs = await db.coupon.findMany({ where: { partner: null }, orderBy: { code: "asc" } });   // Arq 51: os de parceiro ficam em Parceiros
  const usage = await usageOf(cs.map((c) => c.id), now);
  return cs.map((c) => { const u = usage.get(c.id) ?? EMPTY; return { ...c, usage: u, state: couponState(c, u.heldUses, now), fingerprint: couponFingerprint(c) }; });
}

export async function getCouponForPanel(user: SessionUser, id: string, now = new Date()) {
  requirePermission(user, PERM);
  const c = await db.coupon.findUnique({ where: { id: uuid(id) }, include: { partner: { select: { id: true } } } });
  if (!c || c.partner) throw new NotFoundError("Cupom");                 // Arq 51: cupom de parceiro abre em Parceiros
  const usage = (await usageOf([c.id], now)).get(c.id) ?? EMPTY;
  const orders = await db.couponRedemption.findMany({ where: { couponId: c.id }, orderBy: { redeemedAt: "desc" }, take: 30,
    select: { redeemedAt: true, order: { select: { id: true, number: true, status: true, discountCents: true, totalCents: true } } } });
  const history = await db.auditLog.findMany({ where: { entityType: "coupon", entityId: c.id }, orderBy: { createdAt: "desc" }, take: 50, select: { action: true, actorId: true, createdAt: true } });
  const names = new Map((await db.user.findMany({ where: { id: { in: history.map((h) => h.actorId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const redeemed = await db.couponRedemption.count({ where: { couponId: c.id } });
  return { ...c, usage, redeemed, state: couponState(c, usage.heldUses, now), fingerprint: couponFingerprint(c), orders,
    history: history.map((h) => ({ ...h, actorName: h.actorId ? names.get(h.actorId) ?? "—" : "Sistema" })) };
}

// ------------------------------------------------------------------ Arq 51: cupom do PARCEIRO (docs/03-funcionalidades/LINK_PARCEIRO.md)
// O único escritor de cupons continua sendo este arquivo (teste coupons-single-writer). Quem chama (`partners-admin.service`) já conferiu
// o código do aplicativo e as regras do formulário (`parsePartnerForm`); aqui o cupom é gravado com a trava e a auditoria de cupom.

/** Cria o cupom do parceiro: porcentagem, sem limites, sem datas. Código interno aleatório (nunca digitável — o motor recusa). */
export type PartnerCouponFields = { percent: number; isActive: boolean; startsAt: Date | null; endsAt: Date | null };

export async function createPartnerCoupon(tx: Tx, user: SessionUser, f: PartnerCouponFields) {
  requirePermission(user, PERM);
  assertPartnerCoupon(f);
  const code = `${partnersConfig.couponCodePrefix}${randomBytes(6).toString("hex").toUpperCase()}`;
  const c = await tx.coupon.create({ data: { code, type: "percent", value: f.percent, minSubtotalCents: 0, maxUses: null, maxUsesPerCustomer: null, startsAt: f.startsAt, endsAt: f.endsAt, isActive: f.isActive } });
  await audit({ actorType: "user", actorId: user.id, action: "coupon.created", entityType: "coupon", entityId: c.id, after: { partnerCoupon: true, type: "percent", value: f.percent, isActive: f.isActive, startsAt: f.startsAt?.toISOString() ?? null, endsAt: f.endsAt?.toISOString() ?? null } }, tx);
  return c;
}

/** Trava o cupom do parceiro (a MESMA trava do checkout, R-147) e devolve como está. */
export async function lockPartnerCoupon(tx: Tx, couponId: string) { return lockById(tx, couponId, "partner"); }

/** Muda o %, as datas e/ou liga/desliga o cupom do parceiro (trava a linha antes). Nada mudou → não grava nem audita. */
export async function writePartnerCoupon(tx: Tx, user: SessionUser, couponId: string, change: Partial<PartnerCouponFields>) {
  requirePermission(user, PERM);
  const before = await lockById(tx, couponId, "partner");
  const next: PartnerCouponFields = {
    percent: change.percent ?? before.value, isActive: change.isActive ?? before.isActive,
    startsAt: change.startsAt !== undefined ? change.startsAt : before.startsAt, endsAt: change.endsAt !== undefined ? change.endsAt : before.endsAt,
  };
  assertPartnerCoupon(next);
  const t = (d: Date | null) => d?.getTime() ?? null;
  const datesChanged = t(next.startsAt) !== t(before.startsAt) || t(next.endsAt) !== t(before.endsAt);
  if (next.percent === before.value && next.isActive === before.isActive && !datesChanged) return before;
  const c = await tx.coupon.update({ where: { id: couponId }, data: { value: next.percent, isActive: next.isActive, startsAt: next.startsAt, endsAt: next.endsAt } });
  const action = next.percent !== before.value || datesChanged ? "coupon.updated" : next.isActive ? "coupon.resumed" : "coupon.paused";
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  await audit({ actorType: "user", actorId: user.id, action, entityType: "coupon", entityId: couponId,
    before: { value: before.value, isActive: before.isActive, startsAt: iso(before.startsAt), endsAt: iso(before.endsAt) },
    after: { partnerCoupon: true, value: next.percent, isActive: next.isActive, startsAt: iso(next.startsAt), endsAt: iso(next.endsAt) } }, tx);
  return c;
}

function assertPartnerCoupon(f: PartnerCouponFields) {
  if (!Number.isInteger(f.percent) || f.percent < 1 || f.percent > couponsConfig.maxPercent) throw new ValidationError(`O desconto vai de 1% a ${couponsConfig.maxPercent}% (o mesmo teto dos cupons).`, "percent");
  if (f.startsAt && f.endsAt && f.endsAt <= f.startsAt) throw new ValidationError("A data de fim precisa ser depois da data de início.", "endsAt");
}
