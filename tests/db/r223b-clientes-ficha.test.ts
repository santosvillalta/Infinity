/**
 * R-223 — Painel › Clientes, PR B: ficha do cliente (docs/05-seguranca/R-223_TELA_CLIENTES.md §9). Escritos ANTES do código, pelos serviços
 * reais e banco `_test`, com dados de EXEMPLO: só a Administração; quem não aparece na lista não tem ficha; o dinheiro é o mesmo da lista e
 * do Financeiro; documento mascarado; histórico antes de ler; o que veio sem login sai marcado; limites.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, ctx, customer, estoque, leitor, orderFor, setupStore } from "./helpers/stage25";
import { cancelOrder, refundOrder } from "@/modules/orders/orders.service";
import { ForbiddenError } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";
import { permissionForAdminPath } from "@config/admin-menu";
import { openCustomersPanel } from "@/modules/customers/customers-admin.service";
import { openCustomerProfile, PROFILE_LIMITS } from "@/modules/customers/customer-profile.service";

const err = async (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
const ids: Record<string, string> = {};
const DOC = "12345678909"; // CPF de exemplo (dígitos válidos, de ninguém)
const HASH = "e".repeat(64); // resumo de sessão de exemplo
const views = () => db.auditLog.count({ where: { action: "customers.profile.viewed" } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  ids.compra = await customer("a_b@exemplo.test");          // e-mail com "_": o orçamento de "axb@" NÃO é dele
  ids.semPedido = await customer("sem_pedido@exemplo.test");
  ids.excluido = await customer("excluido@exemplo.test");
  ids.visitanteSemPedido = (await db.customer.create({ data: { email: "visitante0@exemplo.test", name: "Visitante Sem Pedido", isGuest: true } })).id;
  ids.visitante = (await db.customer.create({ data: { email: "visitante1@exemplo.test", name: "Visitante Com Pedido", isGuest: true } })).id;
  await db.customer.update({ where: { id: ids.compra }, data: { name: "Marina Exemplo", document: DOC, documentType: "cpf", phone: "11999990000" } });

  const p1 = await orderFor(ids.compra, "a_b@exemplo.test", "paid");
  const p2 = await orderFor(ids.compra, "a_b@exemplo.test", "delivered", 2);
  const estornado = await orderFor(ids.compra, "a_b@exemplo.test", "paid");
  expect((await refundOrder(admin, estornado.orderId, undefined, `r223b-${estornado.orderId}`)).status).toBe("succeeded");
  const cancelado = await orderFor(ids.compra, "a_b@exemplo.test", "awaiting_payment");
  await cancelOrder(admin, cancelado.orderId, "teste: cancelado antes de pagar");
  ids.pedido1 = p1.orderId; ids.pedido2 = p2.orderId;
  await db.order.update({ where: { id: p1.orderId }, data: { placedWithoutAccount: true } });
  const cupom = await db.coupon.create({ data: { code: "CUPOMEXEMPLO", type: "percent", value: 10, minSubtotalCents: 0, isActive: true } });
  const parceiro = await db.partner.create({ data: { slug: "parceiro-exemplo", name: "Parceiro Exemplo", cookieDays: 30, couponId: cupom.id } });
  await db.order.update({ where: { id: p2.orderId }, data: { placedWithoutAccount: false, partnerId: parceiro.id, partnerName: "Parceiro Exemplo", couponCode: "CUPOMEXEMPLO" } });

  await orderFor(ids.visitante, "visitante1@exemplo.test", "paid");
  await orderFor(ids.excluido, "excluido@exemplo.test", "paid");
  await db.customer.update({ where: { id: ids.excluido }, data: { deletedAt: new Date(), email: "anonimo-1@exemplo.test" } });

  const q = { name: "Marina Exemplo", phone: "11999990000" };
  await db.quote.create({ data: { ...q, email: "a_b@exemplo.test", customerId: ids.compra, maintenance: { create: { brand: "Marca Exemplo", panelModel: "Modelo Exemplo" } } } });
  await db.quote.create({ data: { ...q, email: "a_b@exemplo.test" } });                 // sem vínculo: mesmo e-mail exato
  await db.quote.create({ data: { ...q, email: "a_b@exemplo.test", customerId: ids.compra, source: "manual" } }); // lançado pela equipe
  await db.quote.create({ data: { ...q, email: "axb@exemplo.test" } });                 // outra pessoa
  await db.supportCase.create({ data: { customerId: ids.compra, category: "other", subject: "Assunto de exemplo", waitingSince: new Date() } });
  const now = new Date();
  await db.productQuestion.create({ data: { productId: ctx.productId, customerId: ids.compra, body: "Pergunta de exemplo?", createKey: randomUUID(), createdAt: now, updatedAt: now } });
  await db.productReview.create({ data: { productId: ctx.productId, customerId: ids.compra, rating: 5, displayName: "Marina", deliveredAt: now, createKey: randomUUID(), createdAt: now, updatedAt: now } });
  await db.afterSalesRequest.create({ data: { orderId: p2.orderId, customerId: ids.compra, type: "return", reason: "other" } });
  await db.customerSession.create({ data: { customerId: ids.compra, tokenHash: HASH, expiresAt: new Date(Date.now() + 3_600_000) } });
}, 240_000);
afterAll(async () => { if (!process.env.R223_KEEP) await truncateAll(); await db.$disconnect(); });

describe("1. só a Administração", () => {
  it("Atendimento, Estoque e Financeiro recebem ForbiddenError e nada é gravado", async () => {
    const antes = await views();
    for (const u of [atendimento, estoque, leitor]) expect(await err(openCustomerProfile(u, ids.compra))).toBeInstanceOf(ForbiddenError);
    expect(await views()).toBe(antes);
    expect(permissionForAdminPath(`/admin/clientes/${ids.compra}`)).toBe("customers.overview");
  });
});

describe("2. quem não aparece na lista não tem ficha", () => {
  it("excluído, visitante sem pedido, id inexistente ou mal formado: não encontrado", async () => {
    for (const id of [ids.excluido, ids.visitanteSemPedido, randomUUID(), "1", "a_b@exemplo.test", "", undefined])
      expect(await err(openCustomerProfile(admin, id)), String(id)).toBeInstanceOf(NotFoundError);
  });
  it("conta sem compra e visitante com pedido têm ficha", async () => {
    const s = await openCustomerProfile(admin, ids.semPedido);
    expect(s.hasAccount).toBe(true);
    expect(s.totals).toMatchObject({ paidCents: 0, paidOrders: 0, orders: 0, avgCents: null, lastPaidAt: null, firstPaidAt: null, everyDays: null });
    expect(s.orders).toEqual([]); expect(s.topProducts).toEqual([]); expect(s.address).toBeNull();
    const v = await openCustomerProfile(admin, ids.visitante);
    expect(v.hasAccount).toBe(false);
    expect(v.situation).toBe("sem_conta");
    expect(v.totals.paidOrders).toBe(1);
    expect(v.address).toMatchObject({ street: "Rua Teste", city: "São Paulo" });
    await db.address.deleteMany({ where: { customerId: ids.visitante } }); // sem endereço salvo: vale o de entrega do último pedido pago
    expect((await openCustomerProfile(admin, ids.visitante)).address).toMatchObject({ street: "Rua Teste", uf: "SP", fromOrder: true });
  });
});

describe("3. dinheiro: o mesmo da lista e do Financeiro", () => {
  it("estornado e cancelado aparecem nos pedidos e não somam", async () => {
    const f = await openCustomerProfile(admin, ids.compra);
    const linha = (await openCustomersPanel(admin, { pageSize: 100 })).list.rows.find((r) => r.id === ids.compra)!;
    const [soma] = await db.$queryRaw<{ s: bigint; u: bigint }[]>`SELECT COALESCE(SUM(l.revenue_cents),0)::bigint AS s, COALESCE(SUM(l.base_units),0)::bigint AS u
      FROM v_sale_lines_profit l JOIN orders o ON o.id = l.order_ref WHERE l.channel_code = 'site' AND o.customer_id = ${ids.compra}::uuid`;
    expect(f.totals.paidCents).toBe(Number(soma!.s));
    expect(f.totals.paidCents).toBe(linha.paidCents);
    expect(f.totals.paidOrders).toBe(2);
    expect(f.totals.orders).toBe(4);
    expect(f.totals.avgCents).toBe(Math.round(f.totals.paidCents / 2));
    expect(f.orders.map((o) => o.status).sort()).toEqual(["cancelled", "delivered", "paid", "refunded"]);
    expect(f.orders.find((o) => o.id === ids.pedido2)!.items[0]).toMatchObject({ quantity: 2 });
    expect(f.topProducts).toHaveLength(1);
    expect(f.topProducts[0]!.units).toBe(Number(soma!.u));
    expect(f.situation).toBe(linha.situation);
  });
});

describe("4. dado pessoal", () => {
  it("documento mascarado; sem IP, token, senha nem resumo de sessão", async () => {
    const f = await openCustomerProfile(admin, ids.compra);
    expect(f.document).toBe("•••••••8909");
    const json = JSON.stringify(f);
    expect(json).not.toContain(DOC);
    expect(json).not.toContain(HASH);
    expect(json).not.toMatch(/"ip"|password|tokenHash|snapshot/i);
  });
});

describe("5. histórico antes de ler", () => {
  it("grava o id, sem nome, e-mail, telefone ou documento", async () => {
    const antes = await views();
    await openCustomerProfile(admin, ids.compra);
    expect(await views()).toBe(antes + 1);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "customers.profile.viewed" }, orderBy: { createdAt: "desc" } });
    expect(a.actorId).toBe(admin.id);
    expect(a.entityId).toBe(ids.compra);
    expect(JSON.stringify(a)).not.toMatch(/Marina|a_b@|11999990000|12345678909/);
  });
  it("se o registro falhar, a ficha não é devolvida", async () => {
    const falha = async () => { throw new Error("histórico fora"); };
    expect((await err(openCustomerProfile(admin, ids.compra, new Date(), { audit: falha })))?.message).toBe("histórico fora");
  });
});

describe("6. o que veio sem login sai marcado", () => {
  it("pedido sem conta marcado; orçamento do formulário (e-mail digitado) marcado; o de outro e-mail não entra", async () => {
    const f = await openCustomerProfile(admin, ids.compra);
    expect(f.orders.find((o) => o.id === ids.pedido1)!.withoutAccount).toBe(true);
    expect(f.orders.find((o) => o.id === ids.pedido2)!.withoutAccount).toBe(false);
    expect(f.interest.quotes).toMatchObject({ count: 3, typedEmail: 2 });
    expect(f.interest.equipment).toBe("Marca Exemplo Modelo Exemplo");
    expect(f.interest.equipmentTypedEmail).toBe(true);
    expect(f.timeline.filter((t) => t.kind === "quote" && t.unproven)).toHaveLength(2);
  });
});

describe("7. blocos", () => {
  it("relacionamento, como chegou, conta e linha do tempo (da mais nova para a mais antiga)", async () => {
    const f = await openCustomerProfile(admin, ids.compra);
    expect(f.relationship).toMatchObject({ supportCases: 1, openSupportCases: 1, questions: 1, reviews: 1, avgRating: 5, afterSales: 1 });
    expect(f.arrived).toEqual({ partners: ["Parceiro Exemplo"], coupons: ["CUPOMEXEMPLO"] });
    expect(f.account.emailVerifiedAt).not.toBeNull();
    expect(f.account.lastSeenAt).not.toBeNull();
    expect(f.account.deletionRequestedAt).toBeNull();
    const datas = f.timeline.map((t) => t.at.getTime());
    expect(datas).toEqual([...datas].sort((a, b) => b - a));
    expect(new Set(f.timeline.map((t) => t.kind))).toEqual(new Set(["account", "verified", "order", "quote", "question", "review", "support", "afterSales", "lastSeen"]));
  });
  it("cadastro e confirmação no mesmo instante: a confirmação vem acima", async () => {
    const quando = new Date("2026-12-01T12:00:00Z");
    await db.customer.update({ where: { id: ids.semPedido }, data: { createdAt: quando, emailVerifiedAt: quando } });
    expect((await openCustomerProfile(admin, ids.semPedido)).timeline.map((t) => t.kind)).toEqual(["verified", "account"]);
  });
  it("a soma por cliente (separando os pedidos antes) é a mesma da lista, para todos (r310, B3)", async () => {
    const linhas = (await openCustomersPanel(admin, { pageSize: 100 })).list.rows;
    expect(linhas.length).toBeGreaterThan(2);
    for (const l of linhas) {
      const f = await openCustomerProfile(admin, l.id);
      expect(f.totals, l.email).toMatchObject({ paidCents: l.paidCents, paidOrders: l.paidOrders, lastPaidAt: l.lastPaidAt });
    }
  });
  it("pedidos e linha do tempo têm limite, com o total de pedidos escrito", async () => {
    const molde = await db.order.findUniqueOrThrow({ where: { id: ids.pedido1 } });
    const { id: _id, number: _n, idempotencyKey: _k, quoteId: _q, settledPaymentId: _s, ...resto } = molde;
    void _id; void _n; void _k; void _q; void _s;
    await db.order.createMany({ data: Array.from({ length: PROFILE_LIMITS.orders + 5 }, () => ({ ...resto, id: randomUUID(), status: "cancelled" as const,
      customerSnapshot: resto.customerSnapshot as object, shippingAddress: resto.shippingAddress as object, shippingSelected: (resto.shippingSelected ?? {}) as object })) });
    const f = await openCustomerProfile(admin, ids.compra);
    expect(f.orders).toHaveLength(PROFILE_LIMITS.orders);
    expect(f.totals.orders).toBe(4 + PROFILE_LIMITS.orders + 5);
    expect(f.timeline.length).toBeLessThanOrEqual(PROFILE_LIMITS.timeline);
  });
});
