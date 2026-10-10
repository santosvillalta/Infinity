/**
 * Infinity AI — AI-09: AGENTE PROATIVO. Alertas determinísticos (sem provedor de IA), por permissão do dado, só leitura.
 * Cenários reais no banco `_test`: pedido atrasado, dinheiro não confirmado, produto à venda sem estoque, orçamento
 * esperando, queda de vendas e de margem, execução do assistente para revisar. Prova também: nenhum alerta sem base
 * suficiente, nada gravado, nenhuma chamada ao provedor, e quem não vê o dado não recebe o alerta.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import type { Permission } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setAiProviderForTests } from "@/modules/ai/provider";
import type { AiInsightProvider } from "@/modules/ai/ports/ai-insight-provider";
import { proactiveAlerts } from "@/modules/ai/proactive/alerts";

const DAY = 86_400_000;
let admin: SessionUser; let rcv = ""; let pcb = "";
async function userWith(perms: Permission[], name = `t-${randomUUID().slice(0, 8)}`) {
  const role = await db.role.create({ data: { code: name, name, permissions: { create: (await db.permission.findMany({ where: { code: { in: perms } } })).map((p) => ({ permissionId: p.id })) } } });
  const u = await db.user.create({ data: { email: `${name}@teste.local`, passwordHash: "x", name, roles: { create: [{ roleId: role.id }] } } });
  return (await loadSessionUser(u.id))!;
}
async function snapshot() {
  const [r] = await db.$queryRaw<{ h: string }[]>`SELECT md5(
    (SELECT COALESCE(string_agg(md5(p::text), ',' ORDER BY p.id), '') FROM products p) || (SELECT COALESCE(string_agg(md5(o::text), ',' ORDER BY o.id), '') FROM orders o) ||
    (SELECT COALESCE(string_agg(md5(q::text), ',' ORDER BY q.id), '') FROM quotes q) || (SELECT COUNT(*)::text FROM audit_logs) || (SELECT COUNT(*)::text FROM attention_events)) AS h`;
  return r.h;
}
async function mlSale(productId: string, at: Date, price: number, cost: number) {
  const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } }); const ext = `PRO-${randomUUID().slice(0, 8)}`;
  await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId: ext, orderedAt: at, grossCents: price, importedFrom: "spreadsheet", buyerSnapshot: { name: "x" },
    items: { create: [{ productId, externalSku: ext, quantity: 1, baseUnits: 1, unitPriceCents: price, marketplaceFeeCents: 0, shippingCostCents: 0, taxCents: 0, unitCostSnapshotCents: cost }] } } });
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } })).id; pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  // provedor que FALHA se for chamado: alerta proativo nunca usa IA
  setAiProviderForTests({ id: "boom", model: "x", isConfigured: () => true, interpret: async () => { throw new Error("o provedor de IA não pode ser chamado"); } } as AiInsightProvider);
});
afterAll(async () => { setAiProviderForTests(undefined); await truncateAll(); });

describe("AI-09 — alertas proativos", () => {
  it("loja sem nada pendente: nenhum alerta (sem ruído); sem base suficiente não há alerta de tendência", async () => {
    const a = await proactiveAlerts(admin);
    expect(a.filter((x) => ["late_orders", "money_unconfirmed", "sales_drop", "margin_drop", "ai_review"].includes(x.code))).toEqual([]);
  });

  it("cenário real: atrasado, produto à venda sem estoque, orçamento esperando, queda de vendas e de margem, execução para revisar", async () => {
    // pedido pago há 10 dias, sem postagem, com prazo de 1 dia útil ⇒ atrasado
    await db.setting.upsert({ where: { key: "shipping.default_lead_time_days" }, update: { value: 1 }, create: { key: "shipping.default_lead_time_days", value: 1, type: "number", group: "shipping", label: "x" } });
    const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
    const customer = await db.customer.create({ data: { name: "Cliente Proativo", email: `pro-${randomUUID()}@teste.local` } });
    const offer = await db.productOffer.findFirstOrThrow({ where: { productId: rcv } });
    // feito há 20 dias (fora das janelas comparadas de vendas/margem), pago há 10, sem postagem
    await db.order.create({ data: { channelId: site.id, customerId: customer.id, status: "paid", placedAt: new Date(Date.now() - 20 * DAY), paidAt: new Date(Date.now() - 10 * DAY), subtotalCents: 100, totalCents: 100, customerSnapshot: {}, shippingAddress: {},
      items: { create: [{ productId: rcv, offerId: offer.id, quantity: 1, baseUnits: 1, unitPriceCents: 100, totalCents: 100, skuSnapshot: "RCV-DH7508", nameSnapshot: "RCV" }] } } });
    // produto PUBLICADO sem disponível
    await db.product.update({ where: { id: pcb }, data: { status: "active", stockOnHandCached: 0, stockReservedCached: 0, allowBackorder: false } });
    // orçamento novo há 5 dias
    await db.quote.create({ data: { name: "Cliente", email: "c@exemplo.com", phone: "11999999999", status: "new_", createdAt: new Date(Date.now() - 5 * DAY) } });
    // vendas: 10 pedidos com margem 50% no período anterior; 2 pedidos com margem 10% no atual ⇒ queda de vendas e de margem
    for (let k = 0; k < 10; k++) await mlSale(rcv, new Date(Date.now() - 10 * DAY), 10000, 5000);
    for (let k = 0; k < 2; k++) await mlSale(rcv, new Date(Date.now() - 2 * DAY), 10000, 9000);
    // execução do assistente em revisão
    await db.aiProposal.create({ data: { userId: admin.id, requestKey: randomUUID(), tool: "entrada_estoque", toolVersion: 1, status: "needs_review", targets: [], params: {}, preview: {}, observed: {}, blockers: [], warnings: [],
      fingerprint: "a".repeat(64), permsFingerprint: "x", expiresAt: new Date(Date.now() + 60_000), epoch: 2 } });
    const before = await snapshot();
    const a = await proactiveAlerts(admin);
    const codes = a.map((x) => x.code);
    expect(codes).toEqual(expect.arrayContaining(["late_orders", "stockout", "quotes_waiting", "sales_drop", "margin_drop", "ai_review"]));
    expect(a[0].severity).toBe("importante");                                        // ordenados por severidade
    for (const x of a) expect(x.href).toMatch(/^\/admin\//);
    expect(a.find((x) => x.code === "margin_drop")!.title).toMatch(/caiu 40,0 p\.p\./);
    expect(a.find((x) => x.code === "sales_drop")!.ask).toMatch(/conversão/);
    expect(await snapshot()).toBe(before);                                           // só leitura: nada gravado (nem observação)
  });

  it("por permissão do dado: sem pedidos/custos/orçamentos, esses alertas não aparecem (nem a contagem)", async () => {
    const estoque = await userWith(["products.read", "ai.query"]);
    const codes = (await proactiveAlerts(estoque)).map((x) => x.code);
    expect(codes).toContain("stockout");
    expect(codes).not.toEqual(expect.arrayContaining(["late_orders"]));
    for (const c of ["late_orders", "money_unconfirmed", "sales_drop", "margin_drop", "quotes_waiting"]) expect(codes).not.toContain(c);
    const financeiro = await userWith(["finance.read"]);
    const f = (await proactiveAlerts(financeiro)).map((x) => x.code);
    expect(f).toContain("sales_drop"); expect(f).not.toContain("margin_drop");      // margem exige também costs.read
    expect(f).not.toContain("ai_review");                                            // sem ai.query
  });

  it("Checkout Pro (integração com a main): cobrança retida e disputa entram em 'dinheiro a conferir', com as contagens da tela de status", async () => {
    const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
    const customer = await db.customer.create({ data: { name: "Cliente CP", email: `cp-${randomUUID()}@teste.local` } });
    const o = await db.order.create({ data: { channelId: site.id, customerId: customer.id, status: "awaiting_payment", subtotalCents: 100, totalCents: 100, customerSnapshot: {}, shippingAddress: {} } });
    const id = randomUUID();
    await db.checkoutSession.create({ data: { id, orderId: o.id, gateway: "fixture", state: "creating", amountCents: 100, methods: ["credit_card", "pix"], idempotencyKey: `cps-${id}`,
      externalReference: `INFS-AI-${id}`, expectedEnvironment: "homologation", expectedAccountId: "100200300", termEndsAt: new Date(Date.now() + 1_800_000) } });
    await db.checkoutChargeObservation.create({ data: { externalId: "9100000001", sessionId: id, orderId: o.id, verdict: "held_amount", verdictDetail: "teste", firstSource: "job", lastSource: "job" } });
    await db.checkoutChargeObservation.create({ data: { externalId: "9100000002", sessionId: id, orderId: o.id, verdict: "held_amount", verdictDetail: "teste", firstSource: "job", lastSource: "job", disputeOpen: true, disputeKind: "in_mediation" } });
    const money = (await proactiveAlerts(admin)).find((x) => x.code === "money_unconfirmed");
    expect(money?.detail).toMatch(/2 cobrança\(s\) do Checkout Pro retida\(s\) sem efeito/);
    expect(money?.detail).toMatch(/1 cobrança\(s\) em disputa no Mercado Pago/);
  });
});
