import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import * as Pr from "@/modules/pricing/pricing.service";
import { setProductCost, costAt, bundleCostAt } from "@/modules/costs/costs.service";
import { createPromotion, updatePromotion } from "@/modules/promotions/promotions.service";
import { validateCoupon } from "@/modules/coupons/coupons.service";
import { upsertCoupon } from "./helpers/coupons";
import { updateSetting } from "@/modules/settings/settings.service";
import { fromDecimal } from "@/lib/money";
import { weekStartFromCivil } from "@/lib/dates";
import fixture from "../fixtures/vendas-2026-09.json";

const mk = (role: keyof typeof roles): SessionUser => ({ id: "00000000-0000-4000-8000-000000000003", email: "t@x", name: "t", roles: [role], permissions: [...roles[role]] });
const admin = mk("admin"); const atend = mk("atendimento"); const estoque = mk("estoque"); const fin = mk("financeiro");
const SP = (s: string) => new Date(`${s}-03:00`); // horário de São Paulo
let pixOffer100 = ""; let pixOffer1000 = ""; let pcbOffer = ""; let pix = ""; let pcb = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  pixOffer100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  pixOffer1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 9 — preços (dado financeiro crítico)", () => {
  it("produto sem preço no canal site não é vendável; permissão exigida para definir preço; preço em centavos inteiros", async () => {
    await expect(Pr.resolveUnitPrice({ offerId: pcbOffer, quantity: 1 })).rejects.toThrow(/sem preço ativo/);
    await expect(Pr.setChannelPrice(atend, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000 })).rejects.toThrow(ForbiddenError);
    await expect(Pr.setChannelPrice(estoque, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 350.5 })).rejects.toThrow(); // não inteiro
    const cp = await Pr.setChannelPrice(estoque, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000 });
    expect(cp.regularPriceCents).toBe(35000);
    const r = await Pr.resolveUnitPrice({ offerId: pcbOffer, quantity: 1 });
    expect(r).toMatchObject({ unitPriceCents: 35000, source: "regular", lineTotalCents: 35000 });
    expect(await db.auditLog.count({ where: { action: "price.created", entityId: cp.id } })).toBe(1);
    const h = await db.priceHistory.findFirstOrThrow({ where: { offerId: pcbOffer } });
    expect(h).toMatchObject({ field: "regular", oldCents: null, newCents: 35000, changedById: estoque.id, reason: "manual" });
  });

  it("preço do site nunca vem do ML: definir site não toca ML e vice-versa; preço do ML fica só como dado externo", async () => {
    expect(await db.channelPrice.count({ where: { channel: { code: "mercado_livre" } } })).toBe(0);
    await Pr.setChannelPrice(admin, { channelCode: "mercado_livre", offerId: pcbOffer, regularPriceCents: 34000 });
    expect((await Pr.resolveUnitPrice({ offerId: pcbOffer, quantity: 1, channelCode: "site" })).unitPriceCents).toBe(35000);
    expect((await Pr.resolveUnitPrice({ offerId: pcbOffer, quantity: 1, channelCode: "mercado_livre" })).unitPriceCents).toBe(34000);
  });

  it("promo_price com janela: futura → regular; vigente → promo; expirada → regular; regular nunca é destruído; validações", async () => {
    await expect(Pr.setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000, promoPriceCents: 36000 })).rejects.toThrow(/menor que o regular/);
    await expect(Pr.setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000, promoPriceCents: 33250, promoStartsAt: SP("2026-09-20T00:00:00"), promoEndsAt: SP("2026-09-19T00:00:00") })).rejects.toThrow(/depois do início/);
    await Pr.setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000, promoPriceCents: 33250, promoStartsAt: SP("2026-09-20T00:00:00"), promoEndsAt: SP("2026-09-30T00:00:00") });
    const at = (s: string) => Pr.resolveUnitPrice({ offerId: pcbOffer, quantity: 1, at: SP(s) });
    expect((await at("2026-09-19T23:59:59")).source).toBe("regular");     // futura
    expect((await at("2026-09-20T00:00:00")).unitPriceCents).toBe(33250); // vigente (início inclusivo)
    expect((await at("2026-09-29T23:59:59")).source).toBe("promo_price");
    expect((await at("2026-09-30T00:00:00")).source).toBe("regular");     // expirada (fim exclusivo)
    expect((await db.channelPrice.findFirstOrThrow({ where: { offerId: pcbOffer, channel: { code: "site" } } })).regularPriceCents).toBe(35000);
    expect((await at("2026-09-25T12:00:00")).regularPriceCents).toBe(35000); // regular preservado na resposta
  });

  it("tiers: validação de min_qty/passo/ordem/preço; maior faixa atingida vence; oferta inativa e quantidade fora do passo bloqueiam", async () => {
    await Pr.setChannelPrice(admin, { channelCode: "site", offerId: pixOffer100, regularPriceCents: 4975 });
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: pixOffer100, channel: { code: "site" } } });
    await expect(Pr.setPriceTiers(admin, cp.id, [{ minQty: 1, unitPriceCents: 4000 }])).rejects.toThrow(); // Zod: faixa começa em ≥ 2
    await expect(Pr.setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 5000 }])).rejects.toThrow(/mais barata/);
    await expect(Pr.setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 4500 }, { minQty: 10, unitPriceCents: 4600 }])).rejects.toThrow(/mais barata/);
    await Pr.setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 4500 }, { minQty: 10, unitPriceCents: 4000 }]);
    expect((await Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 4 })).source).toBe("regular");
    expect((await Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 5 })).unitPriceCents).toBe(4500);
    expect((await Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 12 })).unitPriceCents).toBe(4000);
    expect(await db.priceHistory.count({ where: { offerId: pixOffer100, field: "tier" } })).toBe(2);
    // passo: oferta com minQty 2 / passo 2
    await db.productOffer.update({ where: { id: pixOffer100 }, data: { minQty: 2, qtyStep: 2 } });
    await expect(Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 3 })).rejects.toThrow(/passo|de 2 em 2/);
    await expect(Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 1 })).rejects.toThrow(/mínima/);
    await expect(Pr.setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 4500 }])).rejects.toThrow(/alcançável/);
    await db.productOffer.update({ where: { id: pixOffer100 }, data: { minQty: 1, qtyStep: 1, isActive: false } });
    await expect(Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 5 })).rejects.toThrow(/inativa/);
    await db.productOffer.update({ where: { id: pixOffer100 }, data: { isActive: true } });
  });

  it("atacado: exige preço + quantidade, abaixo do regular e alcançável; precedência tier > atacado", async () => {
    await expect(Pr.setChannelPrice(admin, { channelCode: "site", offerId: pixOffer100, regularPriceCents: 4975, wholesalePriceCents: 4200 })).rejects.toThrow(/exige preço e quantidade/);
    await Pr.setChannelPrice(admin, { channelCode: "site", offerId: pixOffer100, regularPriceCents: 4975, wholesalePriceCents: 4200, wholesaleMinQty: 3 });
    expect((await Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 3 })).source).toBe("wholesale");   // 3 < tier 5
    expect((await Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 6 })).source).toBe("tier");        // tier vence atacado
  });

  it("promoção (entidade): validações; precedência estrita sobre tier/atacado/promo; aplicada sobre o regular; candidates transparentes", async () => {
    await expect(createPromotion(admin, { name: "Teste", type: "percent", value: 95, startsAt: SP("2026-09-01T00:00:00"), scope: "all" })).rejects.toThrow(/entre 1% e 90%/);
    await expect(createPromotion(admin, { name: "Teste", type: "percent", value: 10, startsAt: SP("2026-09-10T00:00:00"), endsAt: SP("2026-09-05T00:00:00"), scope: "all" })).rejects.toThrow(/depois do início/);
    await expect(createPromotion(admin, { name: "Teste", type: "percent", value: 10, startsAt: SP("2026-09-01T00:00:00"), scope: "products" })).rejects.toThrow(/ao menos um produto/);
    await expect(createPromotion(atend, { name: "Teste", type: "percent", value: 10, startsAt: SP("2026-09-01T00:00:00"), scope: "all" })).rejects.toThrow(ForbiddenError);
    const promo = await createPromotion(admin, { name: "Semana do pixel", type: "percent", value: 5, startsAt: SP("2026-10-01T00:00:00"), endsAt: SP("2026-10-08T00:00:00"), scope: "products", productIds: [pix] });
    expect(await db.auditLog.count({ where: { action: "promotion.created", entityId: promo.id } })).toBe(1);
    const q6 = (s: string) => Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 6, at: SP(s) });
    expect((await q6("2026-09-30T23:59:59")).source).toBe("tier");          // promoção futura → tier
    const during = await q6("2026-10-03T12:00:00");
    expect(during.source).toBe("promotion");                                  // vigente vence tier (precedência estrita — R11)
    expect(during.unitPriceCents).toBe(4975 - Math.round(4975 * 0.05));      // sobre o REGULAR, não sobre o tier
    expect(during.candidates.map((c) => c.source)).toEqual(["promotion", "tier", "wholesale", "promo_price", "regular"]);
    expect(during.candidates.find((c) => c.source === "tier")).toMatchObject({ applicable: true, unitPriceCents: 4500 }); // faixa 5 (qty 6 < 10)
    expect((await q6("2026-10-08T00:00:00")).source).toBe("tier");          // expirada
    await updatePromotion(admin, promo.id, { isActive: false });
    expect((await q6("2026-10-03T12:00:00")).source).toBe("tier");          // desativada
    expect((await db.channelPrice.findFirstOrThrow({ where: { offerId: pixOffer100, channel: { code: "site" } } })).regularPriceCents).toBe(4975);
  });

  it("cupom: nível de pedido, validado no servidor (janela, mínimo, esgotado); combinação com preço resolvido", async () => {
    await upsertCoupon(admin, { code: "bemvindo10", type: "percent", value: 10, minSubtotalCents: 10000, startsAt: SP("2026-09-01T00:00:00"), endsAt: SP("2026-12-31T00:00:00"), maxUses: 1 });
    expect((await validateCoupon("BEMVINDO10", 5000, null, SP("2026-09-10T12:00:00"))).valid).toBe(false);          // abaixo do mínimo
    expect(await validateCoupon("BEMVINDO10", 20000, null, SP("2027-01-05T12:00:00"))).toMatchObject({ valid: false, reason: "Cupom inválido ou indisponível." });   // R-149: uma frase só (sem oráculo)
    const line = await Pr.resolveUnitPrice({ offerId: pixOffer100, quantity: 6, at: SP("2026-09-10T12:00:00") }); // tier(5) 4500 × 6 = 27000
    const c = await validateCoupon("bemvindo10", line.lineTotalCents, null, SP("2026-09-10T12:00:00"));
    expect(line.lineTotalCents).toBe(27000);
    expect(c).toMatchObject({ valid: true, discountCents: 2700 });                                                    // cupom por cima do preço resolvido
    const order = await db.order.create({ data: { channelId: line.channelId, customerId: (await db.customer.create({ data: { email: "cp@x.com", name: "c" } })).id, subtotalCents: 27000, discountCents: 2700, totalCents: 24300, customerSnapshot: {}, shippingAddress: {} } });
    await db.couponRedemption.create({ data: { couponId: (await db.coupon.findUniqueOrThrow({ where: { code: "BEMVINDO10" } })).id, orderId: order.id } });
    expect(await validateCoupon("BEMVINDO10", 20000, null, SP("2026-09-11T12:00:00"))).toMatchObject({ valid: false, reason: "Cupom inválido ou indisponível." });
  });

  it("custos: versionados por data; alteração cria nova vigência sem reescrever a anterior; kit deriva dos componentes; permissão costs.write", async () => {
    expect(await costAt(pcb, SP("2026-08-29T12:00:00"))).toBeNull();
    expect(await costAt(pcb, SP("2026-09-10T12:00:00"))).toBe(18000);
    await expect(setProductCost(estoque, { productId: pcb, unitCostCents: 19000 })).rejects.toThrow(ForbiddenError); // estoque tem costs.read, não write
    await expect(setProductCost(fin, { productId: pcb, unitCostCents: 19000, validFrom: SP("2026-08-01T00:00:00") })).rejects.toThrow(/anterior/);
    const c = await setProductCost(fin, { productId: pcb, unitCostCents: 19000, validFrom: SP("2026-09-15T00:00:00"), note: "novo lote" });
    const old = await db.productCost.findFirstOrThrow({ where: { productId: pcb, unitCostCents: 18000 } });
    expect(old.validTo?.toISOString()).toBe(SP("2026-09-15T00:00:00").toISOString());
    expect(await costAt(pcb, SP("2026-09-10T12:00:00"))).toBe(18000);   // passado intacto
    expect(await costAt(pcb, SP("2026-09-16T12:00:00"))).toBe(19000);
    expect(await db.auditLog.count({ where: { action: "product.cost.set", entityId: pcb } })).toBe(1);
    expect(c.source).toBe("manual");
    const kit = await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" } });
    await expect(setProductCost(fin, { productId: kit.id, unitCostCents: 1 })).rejects.toThrow(/derivado/);
    expect(await bundleCostAt(kit.id)).toBeNull(); // sem BOM → NULL (não inventado)
  });

  it("alterar custo e preço NÃO altera pedido antigo (snapshots) e a margem usa o custo da data da venda", async () => {
    const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
    const cust = await db.customer.create({ data: { email: "snap@x.com", name: "s" } });
    const soldAt = SP("2026-09-10T15:00:00");
    const price = await Pr.resolveUnitPrice({ offerId: pcbOffer, quantity: 1, at: soldAt });
    const order = await db.order.create({ data: { channelId: site.id, customerId: cust.id, status: "paid", placedAt: soldAt, subtotalCents: price.lineTotalCents, totalCents: price.lineTotalCents, customerSnapshot: {}, shippingAddress: {},
      items: { create: { productId: pcb, offerId: pcbOffer, skuSnapshot: "PCB-P39", nameSnapshot: "PCB", quantity: 1, baseUnits: 1, unitPriceCents: price.unitPriceCents, totalCents: price.lineTotalCents, unitCostSnapshotCents: await costAt(pcb, soldAt) } } } });
    await Pr.setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 39900 });
    await setProductCost(fin, { productId: pcb, unitCostCents: 21000, validFrom: SP("2026-09-17T00:00:00") });
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    expect(item.unitPriceCents).toBe(35000); expect(item.unitCostSnapshotCents).toBe(18000);
    const [line] = await db.$queryRaw<{ revenue_cents: number; cost_cents: number; profit_cents: number }[]>`SELECT revenue_cents, cost_cents, profit_cents FROM v_sale_lines_profit WHERE order_ref = ${order.id}::uuid`;
    expect(Number(line.revenue_cents)).toBe(35000); expect(Number(line.cost_cents)).toBe(18000); expect(Number(line.profit_cents)).toBe(17000);
  });

  it("margem estimada: custo NULL → margem NULL + alerta; alerta abaixo do mínimo; imposto vem de settings (configurável, não hard-coded)", async () => {
    const semCusto = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } });
    const off = await db.productOffer.findFirstOrThrow({ where: { productId: semCusto.id } });
    await Pr.setChannelPrice(admin, { channelCode: "site", offerId: off.id, regularPriceCents: 35000 });
    const m0 = await Pr.estimateMargin(admin, { offerId: off.id });
    expect(m0.profitCents).toBeNull(); expect(m0.marginRatio).toBeNull(); expect(m0.alerts[0]).toMatch(/sem custo/);
    await expect(Pr.estimateMargin(atend, { offerId: off.id })).rejects.toThrow(ForbiddenError);
    const m1 = await Pr.estimateMargin(admin, { offerId: pcbOffer, at: SP("2026-09-10T12:00:00") }); // preço agora 39900 (regular), custo 18000 na data
    expect(m1).toMatchObject({ unitPriceCents: 39900, unitCostCents: 18000, taxCents: 0, feeCents: 0, profitCents: 21900 });
    await updateSetting(admin, "finance.tax_rate", 6);
    const m2 = await Pr.estimateMargin(admin, { offerId: pcbOffer, at: SP("2026-09-10T12:00:00") });
    expect(m2.taxCents).toBe(2394); expect(m2.profitCents).toBe(39900 - 18000 - 2394);
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: "finance.tax_rate" } })).toBe(1);
    await updateSetting(admin, "finance.tax_rate", 0);
    await Pr.setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 19500 }); // margem ~ -7,7% com custo 21000
    const m3 = await Pr.estimateMargin(admin, { offerId: pcbOffer });
    expect(m3.belowMinimum).toBe(true); expect(m3.alerts.join(" ")).toMatch(/abaixo do mínimo|Prejuízo/);
  });

  it("timezone: venda às 23h de domingo em SP cai na semana anterior; promoção começa à meia-noite de SP, não de UTC", async () => {
    expect(weekStartFromCivil("2026-09-13")).toBe("2026-09-07");
    const [w] = await db.$queryRaw<{ ws: Date }[]>`SELECT week_start(${SP("2026-09-13T23:30:00")}::timestamptz) AS ws`;
    expect(new Date(w.ws).toISOString().slice(0, 10)).toBe("2026-09-07");
    await Pr.setChannelPrice(admin, { channelCode: "site", offerId: pixOffer1000, regularPriceCents: 34935, promoPriceCents: 33887, promoStartsAt: SP("2026-09-20T00:00:00"), promoEndsAt: SP("2026-09-21T00:00:00") });
    expect((await Pr.resolveUnitPrice({ offerId: pixOffer1000, quantity: 1, at: new Date("2026-09-20T02:59:59Z") })).source).toBe("regular");     // 23:59:59 de 19/09 em SP
    expect((await Pr.resolveUnitPrice({ offerId: pixOffer1000, quantity: 1, at: new Date("2026-09-20T03:00:00Z") })).source).toBe("promo_price"); // 00:00 de 20/09 em SP
  });
});

describe("Regressão financeira — semana de 07/09/2026 (docs/01-negocio-e-dados/01-ANALISE-DADOS.md §1.1, fórmula da planilha)", () => {
  it("reproduz receita, custo, tarifa, frete, lucro, margem, 6 pedidos e 8 itens a partir das 11 linhas do fixture", async () => {
    const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    // agrupa -A/-B em um pedido; resolve SKU por alias (inclui aliases pending_confirmation, como o importador fará com confirmação)
    const byOrder = new Map<string, typeof fixture.rows>();
    for (const r of fixture.rows) { const base = r.line.replace(/-[A-Z]$/, ""); byOrder.set(base, [...(byOrder.get(base) ?? []), r]); }
    for (const [externalOrderId, rows] of byOrder) {
      const orderedAt = SP(`${rows[0].date}T12:00:00`);
      const items = [];
      for (const r of rows) {
        const alias = await db.productAlias.findUniqueOrThrow({ where: { alias: r.sku }, include: { offer: true } });
        const packQty = alias.offer?.packQty ?? 1;
        const unitCost = await costAt(alias.productId!, orderedAt); // custo POR UNIDADE BASE na data da venda
        items.push({ productId: alias.productId!, offerId: alias.offerId, externalSku: r.sku, externalLineRef: r.line.match(/-[A-Z]$/)?.[0] ?? null, quantity: r.qty, baseUnits: r.qty * packQty,
          unitPriceCents: fromDecimal(r.unitPrice), marketplaceFeeCents: fromDecimal(r.fee), shippingCostCents: fromDecimal(r.shipping), taxCents: 0, unitCostSnapshotCents: unitCost });
      }
      await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId, orderedAt, grossCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0), importedFrom: "spreadsheet", items: { create: items } } });
    }
    const [k] = await db.$queryRaw<Record<string, unknown>[]>`SELECT * FROM v_weekly_kpis WHERE channel_code = 'mercado_livre' AND week_start = '2026-09-07'`;
    const n = (v: unknown) => Number(v);
    expect(n(k.revenue_cents)).toBe(161373);       // R$ 1.613,73
    expect(n(k.cost_cents)).toBe(77000);           // R$ 770,00
    expect(n(k.channel_fee_cents)).toBe(26591);    // R$ 265,91
    expect(n(k.shipping_cost_cents)).toBe(14045);  // R$ 140,45
    expect(n(k.tax_cents)).toBe(0);
    expect(n(k.profit_cents)).toBe(43737);         // R$ 437,37
    expect(n(k.margin_ratio)).toBeCloseTo(0.2710, 4);
    expect(n(k.orders_count)).toBe(6);
    expect(n(k.items_count)).toBe(8);
    expect(n(k.line_count)).toBe(8);
    expect(n(k.avg_ticket_cents)).toBeCloseTo(26895.5, 0); // R$ 268,95 por pedido (não 201,72 por linha)
    expect(n(k.missing_cost_lines)).toBe(0);
    // frete negativo (-0,99) da semana de 24/08 aceito e agregado
    const [w0] = await db.$queryRaw<Record<string, unknown>[]>`SELECT shipping_cost_cents FROM v_weekly_kpis WHERE channel_code = 'mercado_livre' AND week_start = '2026-08-24'`;
    const expectedW0 = fixture.rows.filter((r) => r.date === "2026-08-30").reduce((t, r) => t + fromDecimal(r.shipping), 0);
    expect(n(w0.shipping_cost_cents)).toBe(expectedW0); // inclui -0,99
  });
});
