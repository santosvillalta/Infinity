/**
 * Painel › Clientes, PR B: ficha de UM cliente (docs/05-seguranca/R-223_TELA_CLIENTES.md §9). SÓ LEITURA e só a Administração
 * (`customers.overview`). Quem tem ficha e o dinheiro vêm da MESMA base da lista (`base`): excluído não abre; visitante só com pedido.
 * Ordem: permissão → id → registro no histórico (`customers.profile.viewed`, só o id) → leitura. Falhou o registro, nada é lido.
 * O que foi ligado só por um e-mail digitado sai marcado (`unproven`/`withoutAccount`): não é prova de quem fez.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { audit as auditLog } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { maskDocument } from "@/modules/privacy/privacy-export.service";
import { base, salesOf, situationOf, type CustomerSituation } from "@/modules/customers/customers-admin.service";

export const PROFILE_LIMITS = { orders: 30, items: 20, timeline: 40, products: 5, arrived: 10 } as const;
const DAY = 86_400_000;

export type TimelineKind = "account" | "verified" | "order" | "quote" | "question" | "review" | "support" | "afterSales" | "lastSeen";
export type TimelineEvent = { kind: TimelineKind; at: Date; unproven: boolean; byStore?: boolean; number?: number; status?: string; cents?: number };
export type ProfileOrder = {
  id: string; number: number; status: string; placedAt: Date; totalCents: number; withoutAccount: boolean;
  items: { name: string; offer: string | null; quantity: number }[]; moreItems: number;
};
export type CustomerProfile = {
  id: string; name: string; companyName: string | null; company: boolean; hasAccount: boolean; situation: CustomerSituation;
  email: string; phone: string | null; document: string | null; documentKind: "cpf" | "cnpj" | null;
  address: { street: string; number: string; city: string; uf: string; fromOrder: boolean; unproven: boolean } | null;
  totals: { paidCents: number; paidOrders: number; orders: number; avgCents: number | null; firstPaidAt: Date | null; lastPaidAt: Date | null; everyDays: number | null };
  orders: ProfileOrder[];
  topProducts: { name: string; units: number }[];
  interest: { cart: { name: string; quantity: number }[]; quotes: { count: number; lastAt: Date | null; typedEmail: number }; equipment: string | null; equipmentTypedEmail: boolean };
  relationship: { supportCases: number; openSupportCases: number; questions: number; reviews: number; avgRating: number | null; afterSales: number; refunds: number };
  arrived: { partners: string[]; coupons: string[] };
  account: { createdAt: Date; emailVerifiedAt: Date | null; lastSeenAt: Date | null; deletionRequestedAt: Date | null };
  timeline: TimelineEvent[];
};

type Head = {
  id: string; name: string; company_name: string | null; email: string; phone: string | null; document: string | null; document_type: "cpf" | "cnpj" | null;
  company: boolean | null; is_guest: boolean; email_verified_at: Date | null; created_at: Date; last_seen_at: Date | null;
  paid_orders: number; paid_cents: bigint; first_paid_at: Date | null; last_paid_at: Date | null; gone: boolean;
};

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

async function readProfile(tx: Prisma.TransactionClient, id: string, now: Date): Promise<CustomerProfile | null> {
  const [h] = await tx.$queryRaw<Head[]>`${base(now, id)}
    SELECT x.id, x.name, x.company_name, x.email, x.phone, x.document, x.document_type, x.company, x.is_guest, x.email_verified_at, x.created_at,
           x.last_seen_at, x.paid_orders, x.paid_cents, x.first_paid_at, x.last_paid_at, x.gone
      FROM x`;
  if (!h) return null;
  const mine = { customerId: id };
  const take = PROFILE_LIMITS.timeline;
  const newest = [{ createdAt: "desc" as const }, { id: "desc" as const }];
  // orçamentos: os ligados à conta + os SEM vínculo com o mesmo e-mail, por igualdade exata (nunca ILIKE: "_" e "%" são curingas)
  const quoteWhere: Prisma.QuoteWhereInput = { OR: [mine, { customerId: null, email: h.email }] };

  const address = await tx.address.findFirst({ where: mine, orderBy: [{ isDefault: "desc" }, { id: "asc" }], select: { street: true, number: true, city: true, state: true } });
  // r310 (M2): quem tem conta só recebe endereço salvo ou de pedido feito COM a conta aberta (o de uma compra sem login pode ser de outra pessoa)
  const lastPaidOrder = address ? null : await tx.order.findFirst({
    where: { ...mine, status: { in: ["paid", "preparing", "shipped", "delivered"] }, ...(h.is_guest ? {} : { placedWithoutAccount: false }) },
    orderBy: { placedAt: "desc" }, select: { shippingAddress: true },
  });
  const orderCount = await tx.order.count({ where: mine });
  const orders = await tx.order.findMany({
    where: mine, orderBy: [{ placedAt: "desc" }, { id: "desc" }], take: PROFILE_LIMITS.orders,
    select: { id: true, number: true, status: true, placedAt: true, totalCents: true, placedWithoutAccount: true,
      _count: { select: { items: true } }, items: { take: PROFILE_LIMITS.items, orderBy: { id: "asc" }, select: { nameSnapshot: true, offerLabelSnapshot: true, quantity: true } } },
  });
  const units = await tx.$queryRaw<{ product_id: string; u: bigint }[]>`
    SELECT l.product_id, SUM(l.base_units)::bigint AS u FROM ${salesOf(id)} l
     WHERE l.channel_code = 'site' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${PROFILE_LIMITS.products}`;
  const names = new Map((await tx.product.findMany({ where: { id: { in: units.map((u) => u.product_id) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const cart = await tx.cart.findFirst({
    where: { ...mine, expiresAt: { gt: now }, items: { some: {} } }, orderBy: { createdAt: "desc" },
    select: { items: { take: PROFILE_LIMITS.items, select: { quantity: true, product: { select: { name: true } } } } },
  });

  const quoteCount = await tx.quote.count({ where: quoteWhere });
  const quoteTyped = await tx.quote.count({ where: { AND: [quoteWhere, { source: "site" }] } });
  const quotes = await tx.quote.findMany({ where: quoteWhere, orderBy: newest, take, select: { number: true, createdAt: true, source: true } });
  const maintenance = await tx.quote.findFirst({ where: { AND: [quoteWhere, { maintenance: { isNot: null } }] }, orderBy: newest, select: { source: true, maintenance: { select: { brand: true, panelModel: true } } } });
  const equipment = [maintenance?.maintenance?.brand, maintenance?.maintenance?.panelModel].map(text).filter(Boolean).join(" ") || null;

  const supportCount = await tx.supportCase.count({ where: mine });
  const supportOpen = await tx.supportCase.count({ where: { ...mine, status: { not: "resolved" } } });
  const support = await tx.supportCase.findMany({ where: mine, orderBy: newest, take, select: { number: true, createdAt: true, origin: true } });
  const questionCount = await tx.productQuestion.count({ where: mine });
  const questions = await tx.productQuestion.findMany({ where: mine, orderBy: newest, take, select: { createdAt: true } });
  const rating = await tx.productReview.aggregate({ where: mine, _count: { _all: true }, _avg: { rating: true } });
  const reviews = await tx.productReview.findMany({ where: mine, orderBy: newest, take, select: { createdAt: true } });
  const afterCount = await tx.afterSalesRequest.count({ where: mine });
  const after = await tx.afterSalesRequest.findMany({ where: mine, orderBy: newest, take, select: { createdAt: true } });
  // r310 (M1): total = o pedido já marcado "Estornado"; parcial = estorno confirmado que o Financeiro desconta, feito na loja OU no painel do provedor
  const [refunded] = await tx.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*)::bigint AS n FROM orders o WHERE o.customer_id = ${id}::uuid
       AND (o.status = 'refunded' OR o.id IN (SELECT l.order_ref FROM ${salesOf(id)} l WHERE l.refunded_cents > 0))`;

  const partners = await tx.order.findMany({ where: { ...mine, partnerName: { not: null } }, distinct: ["partnerName"], orderBy: { partnerName: "asc" }, take: PROFILE_LIMITS.arrived, select: { partnerName: true } });
  const coupons = await tx.order.findMany({ where: { ...mine, couponCode: { not: null } }, distinct: ["couponCode"], orderBy: { couponCode: "asc" }, take: PROFILE_LIMITS.arrived, select: { couponCode: true } });
  const deletion = await tx.accountDeletionRequest.findFirst({ where: { ...mine, status: { in: ["pending", "blocked"] } }, orderBy: { requestedAt: "asc" }, select: { requestedAt: true } });
  const privacy = await tx.privacyRequest.findFirst({ where: { ...mine, kind: "anonymize", status: { in: ["open", "in_progress"] } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });

  const paidOrders = Number(h.paid_orders);
  const paidCents = Number(h.paid_cents);
  const shipping = (lastPaidOrder?.shippingAddress ?? null) as Record<string, unknown> | null;
  const list: ProfileOrder[] = orders.map((o) => ({
    id: o.id, number: Number(o.number), status: o.status, placedAt: o.placedAt, totalCents: o.totalCents, withoutAccount: o.placedWithoutAccount,
    items: o.items.map((i) => ({ name: i.nameSnapshot, offer: i.offerLabelSnapshot, quantity: i.quantity })), moreItems: o._count.items - o.items.length,
  }));
  const timeline: TimelineEvent[] = [
    // no mesmo instante, a confirmação aparece ACIMA do cadastro (a ordenação é estável e vai da mais nova para a mais antiga)
    ...(h.email_verified_at ? [{ kind: "verified" as const, at: h.email_verified_at, unproven: false }] : []),
    { kind: "account" as const, at: h.created_at, unproven: h.is_guest },
    ...(h.last_seen_at ? [{ kind: "lastSeen" as const, at: h.last_seen_at, unproven: false }] : []),
    ...list.map((o) => ({ kind: "order" as const, at: o.placedAt, unproven: o.withoutAccount, number: o.number, status: o.status, cents: o.totalCents })),
    ...quotes.map((q) => ({ kind: "quote" as const, at: q.createdAt, unproven: q.source === "site", number: Number(q.number) })),
    ...support.map((s) => ({ kind: "support" as const, at: s.createdAt, unproven: false, byStore: s.origin === "staff", number: Number(s.number) })),
    ...questions.map((q) => ({ kind: "question" as const, at: q.createdAt, unproven: false })),
    ...reviews.map((r) => ({ kind: "review" as const, at: r.createdAt, unproven: false })),
    ...after.map((a) => ({ kind: "afterSales" as const, at: a.createdAt, unproven: false })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, PROFILE_LIMITS.timeline);

  return {
    id: h.id, name: h.name, companyName: h.company_name, company: !!h.company, hasAccount: !h.is_guest, situation: situationOf(h),
    email: h.email, phone: h.phone, document: maskDocument(h.document), documentKind: h.document ? h.document_type : null,
    address: address ? { street: address.street, number: address.number, city: address.city, uf: address.state, fromOrder: false, unproven: h.is_guest }
      : shipping && text(shipping.city) ? { street: text(shipping.street), number: text(shipping.number), city: text(shipping.city), uf: text(shipping.state).toUpperCase(), fromOrder: true, unproven: h.is_guest } : null,
    totals: {
      paidCents, paidOrders, orders: orderCount, avgCents: paidOrders ? Math.round(paidCents / paidOrders) : null,
      firstPaidAt: h.first_paid_at, lastPaidAt: h.last_paid_at,
      everyDays: paidOrders > 1 && h.first_paid_at && h.last_paid_at ? Math.round((h.last_paid_at.getTime() - h.first_paid_at.getTime()) / DAY / (paidOrders - 1)) : null,
    },
    orders: list,
    topProducts: units.map((u) => ({ name: names.get(u.product_id) ?? "Produto removido", units: Number(u.u) })),
    interest: {
      cart: cart?.items.map((i) => ({ name: i.product.name, quantity: i.quantity })) ?? [],
      quotes: { count: quoteCount, lastAt: quotes[0]?.createdAt ?? null, typedEmail: quoteTyped },
      equipment, equipmentTypedEmail: !!equipment && maintenance?.source === "site",
    },
    relationship: { supportCases: supportCount, openSupportCases: supportOpen, questions: questionCount, reviews: rating._count._all, avgRating: rating._avg.rating, afterSales: afterCount, refunds: Number(refunded?.n ?? 0) },
    arrived: { partners: partners.map((p) => p.partnerName!), coupons: coupons.map((c) => c.couponCode!) },
    account: { createdAt: h.created_at, emailVerifiedAt: h.email_verified_at, lastSeenAt: h.last_seen_at, deletionRequestedAt: deletion?.requestedAt ?? privacy?.createdAt ?? null },
    timeline,
  };
}

/** Abre a ficha. `deps.audit` existe só para o teste provar que a falha do registro impede a ficha. */
export async function openCustomerProfile(user: SessionUser, rawId: unknown, now = new Date(), deps: { audit: typeof auditLog } = { audit: auditLog }) {
  requirePermission(user, "customers.overview");
  const parsed = z.string().uuid().safeParse(rawId);
  if (!parsed.success) throw new NotFoundError("Cliente");
  const id = parsed.data.toLowerCase();
  await deps.audit({ actorType: "user", actorId: user.id, action: "customers.profile.viewed", entityType: "customer", entityId: id });
  const profile = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SET LOCAL jit = off`;
    return readProfile(tx, id, now);
  }, { timeout: 30_000 });
  if (!profile) throw new NotFoundError("Cliente");
  return profile;
}
