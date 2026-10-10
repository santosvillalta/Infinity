/**
 * Etapa 26A — REVISÃO DE REGRAS (banco `_test`). NÃO muda regra: prova e documenta o comportamento atual.
 *  1) Precedência promoção × faixa por quantidade × atacado (strict_precedence): exemplo concreto em que a promoção
 *     deixa a compra MAIS CARA; o checkout cobra isso e grava a origem; a prévia pede ciência (tier/atacado).
 *     → DECISÃO DE NEGÓCIO PENDENTE (docs/08-historico/HANDOFF_26A.md). Se a regra mudar, estes testes mudam JUNTO, de propósito.
 *  2) Orçamento recusado pode ser reaberto (decisão sem efeito externo); histórico preservado; convertido segue terminal.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import type { SessionUser } from "@/modules/auth/rbac";
import { resolveUnitPrice, setChannelPrice, setPriceTiers } from "@/modules/pricing/pricing.service";
import * as P from "@/modules/promotions/promotions.service";
import { changeQuoteStatus, canQuoteTransition } from "@/modules/quotes/quotes.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { pricingConfig } from "@config/pricing";

const DAY = 86_400_000; const T0 = Date.now();
let boss: SessionUser;
const draft = { name: "Promo 10% (regra)", type: "percent", value: 10, startsAt: new Date(T0 - DAY), endsAt: new Date(T0 + 5 * DAY), scope: "products", productIds: [] as string[] };
const unit = async (qty: number) => resolveUnitPrice({ offerId: ctx.off100, channelCode: "site", quantity: qty });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  boss = await staffUser("admin", "adm26a-regras@x.test", "Admin Regras");
  draft.productIds = [ctx.productId];
  // regular 100,00 · atacado 85,00 a partir de 10 · faixa 80,00 a partir de 5
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 10_000, wholesalePriceCents: 8_500, wholesaleMinQty: 10 });
  const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: ctx.off100, channel: { code: "site" } } });
  await setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 8_000 }]);
}, 180_000);
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26A — precedência promoção × faixa × atacado (comportamento ATUAL, sem mudança)", () => {
  it("sem promoção: 1 un. = 100,00 (regular); 5 un. = 80,00 (faixa); 10 un. = 80,00 (faixa vence atacado pela precedência)", async () => {
    expect(pricingConfig.strategy).toBe("strict_precedence");
    expect(pricingConfig.unitPrecedence).toEqual(["promotion", "tier", "wholesale", "promo_price", "regular"]);
    expect((await unit(1)).unitPriceCents).toBe(10_000);
    expect(await unit(5)).toMatchObject({ unitPriceCents: 8_000, source: "tier" });
    expect(await unit(10)).toMatchObject({ unitPriceCents: 8_000, source: "tier" });
  });

  it("prévia pede CIÊNCIA: faixa (80,00) e atacado (85,00) mais baratos que a promoção (90,00)", async () => {
    const pv = await P.previewPromotion(boss, draft);
    const codes = pv.acks.map((a) => a.code);
    expect(codes).toContain(`tier:${ctx.off100}`);
    expect(codes).toContain(`wholesale:${ctx.off100}`);
    expect(pv.acks.find((a) => a.code === `tier:${ctx.off100}`)!.message).toMatch(/MAIS CARO que a faixa/);
  });

  it("com a promoção publicada: 5 un. passam a custar 90,00 (antes 80,00) — a promoção deixa a compra MAIS CARA; checkout cobra e grava a origem", async () => {
    const pv = await P.previewPromotion(boss, draft);
    const pub = await P.savePromotion(boss, { mode: "publish", draft, fingerprint: pv.fingerprint, ack: pv.acks.map((a) => a.code) });
    expect((await unit(1)).unitPriceCents).toBe(9_000);                                            // 1 un.: promoção ajuda
    const five = await unit(5);
    expect(five).toMatchObject({ unitPriceCents: 9_000, source: "promotion", promotionId: pub.id });
    expect(five.candidates.find((c) => c.source === "tier")).toMatchObject({ unitPriceCents: 8_000, applicable: true }); // faixa existia e era menor
    const cid = await customer("regra-tier@exemplo.com");
    const o = await orderFor(cid, "regra-tier@exemplo.com", "awaiting_payment", 5);
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect([item.unitPriceCents, item.priceSource, item.promotionId, item.regularUnitPriceCents]).toEqual([9_000, "promotion", pub.id, 10_000]);
    const p = await db.promotion.findUniqueOrThrow({ where: { id: pub.id } });
    await P.endPromotion(boss, { id: p.id, version: p.version });
    expect((await unit(5)).unitPriceCents).toBe(8_000);                                            // encerrada: volta a faixa
  });
});

describe("26A — orçamento recusado é reconsiderável (sem efeito externo)", () => {
  it("recusado → em análise (reaberto); a recusa continua no histórico; convertido segue terminal", async () => {
    const q = await db.quote.create({ data: { name: "Cliente Regra", email: "orc-regra@exemplo.com", phone: "11900000000" } });
    await changeQuoteStatus(admin, q.id, "rejected", "cliente desistiu");
    await changeQuoteStatus(admin, q.id, "in_progress", "cliente voltou");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("in_progress");
    const hist = (await db.auditLog.findMany({ where: { entityType: "quote", entityId: q.id }, orderBy: { createdAt: "asc" } })).map((h) => h.action);
    expect(hist).toEqual(["quote.status.rejected", "quote.status.in_progress"]);                  // nada apagado
    expect(canQuoteTransition("converted", "in_progress")).toBe(false);
    expect(canQuoteTransition("rejected", "sent")).toBe(false);                                    // reabrir = voltar à análise, não pular etapas
  });
});
