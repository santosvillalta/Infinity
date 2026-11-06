/**
 * Arquiteto 29 — "loja mais rápida" (pedido do dono; B-4 da revisão do #169 e baixas do #166), escrito ANTES da mudança, no banco `_test`.
 * A PRÉVIA de uma promoção (tela Promoções → Nova) lia, por oferta do escopo, ~8 consultas (preço da oferta, canal, preço do canal, promoções,
 * faixa, preço do canal outra vez, custo). Numa promoção "para a loja inteira" com o catálogo cheio isso vira milhares de idas ao banco.
 * Agora o preço, as faixas e o custo vêm em LOTE. Dinheiro: nenhum valor da prévia pode mudar — nem o que é mostrado, nem os avisos, nem
 * a impressão digital que o "Publicar" confere. Por isso cada oferta é conferida contra o preço oferta a oferta (`resolveUnitPrice`, a regra
 * do carrinho) e contra os avisos escritos à mão; e o NÚMERO DE CONSULTAS tem de ficar parado quando o catálogo cresce.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { countQueries } from "./helpers/query-counter";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { resolveUnitPrice, setChannelPrice } from "@/modules/pricing/pricing.service";
import { setProductCost } from "@/modules/costs/costs.service";
import { setBundleItems } from "@/modules/products/products.service";
import { previewPromotion } from "@/modules/promotions/promotions.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000029f1", email: "arq29@x", name: "Admin Arq29", roles: ["admin"], permissions: [...roles.admin] };
const semCusto: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000029f2", permissions: roles.admin.filter((p) => p !== "costs.read") };
const AT = new Date();
const DAY = 86_400_000;
const offer = (sku: string, packQty = 1) => db.productOffer.findFirstOrThrow({ where: { product: { sku }, packQty }, include: { product: true } });
const preco = (offerId: string, regularPriceCents: number, extra: Record<string, unknown> = {}) => setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents, ...extra });
// janela FIXA: a prévia compara preços em `startsAt` (futuro) ou agora — o mesmo rascunho para todas as chamadas
const draft = (extra: Record<string, unknown> = {}) => ({ name: "Queima do estoque (teste)", type: "percent", value: 10, startsAt: new Date(AT.getTime() - DAY), endsAt: new Date(AT.getTime() + 6 * DAY), scope: "all", productIds: [], ...extra });
const ids: Record<string, string> = {};
// "agora" da prévia: DEPOIS dos custos do preparo (o custo vale a partir de quando foi cadastrado)
let NOW = new Date();

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const a = await offer("RCV-MRV412"); ids.a = a.id;                                    // só regular
  await preco(a.id, 30000);
  const b = await offer("RCV-DH7508"); ids.b = b.id;                                    // preço promocional manual vigente, MAIS BARATO que a promoção
  await preco(b.id, 25000, { promoPriceCents: 20000, promoStartsAt: new Date(AT.getTime() - DAY), promoEndsAt: new Date(AT.getTime() + 20 * DAY) });
  const f = await offer("CI-PENDENTE"); ids.f = f.id;                                   // faixa por quantidade MAIS BARATA que a promoção
  await preco(f.id, 34935);
  const cpF = await db.channelPrice.findFirstOrThrow({ where: { offerId: f.id } });
  await db.priceTier.create({ data: { channelPriceId: cpF.id, minQty: 1, unitPriceCents: 30000 } });
  await db.priceTier.create({ data: { channelPriceId: cpF.id, minQty: 5, unitPriceCents: 28000 } });
  const g = await offer("KIT-RCV-10"); ids.g = g.id;                                    // kit com atacado MAIS BARATO que a promoção
  await preco(g.id, 60000, { wholesalePriceCents: 50000, wholesaleMinQty: 2 });
  const e100 = await offer("PIX-P39-OUT", 100); const e1000 = await offer("PIX-P39-OUT", 1000);   // pacotes do mesmo produto
  ids.e100 = e100.id; ids.e1000 = e1000.id;
  await preco(e100.id, 4975); await preco(e1000.id, 34935);
  const d = await offer("PCB-P39"); ids.d = d.id;                                       // já tem outra promoção ativa (por produto): a de menor preço vence
  await preco(d.id, 35000);
  await db.promotion.create({ data: { name: "PCB 25%", type: "percent", value: 25, scope: "products", startsAt: new Date(AT.getTime() - DAY), isActive: true, publishedAt: new Date(AT.getTime() - DAY),
    items: { create: [{ productId: d.product.id }] } } });
  const semPreco = await offer("PIX-P29", 100); ids.semPreco = semPreco.id;              // sem preço no site → fica de fora, contado
  const inativo = await offer("RCV-DH7512"); ids.inativo = inativo.id;                  // preço desativado → fora
  await preco(inativo.id, 26370, { isActive: false });
  // custos: simples com custo, simples sem custo (aviso), e o kit pelas peças
  const rcv = await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" } });
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  const kit = await db.product.findUniqueOrThrow({ where: { sku: "KIT-RCV-10" } });
  await setProductCost(admin, { productId: rcv.id, unitCostCents: 1000, note: "teste" });
  await setProductCost(admin, { productId: pix.id, unitCostCents: 20, note: "teste" });
  await setBundleItems(admin, kit.id, [{ componentProductId: rcv.id, quantity: 10 }, { componentProductId: pix.id, quantity: 100 }]);
  NOW = new Date(Date.now() + 1000);
}, 240_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Arq29 — prévia de promoção: mesmos valores, consultas em lote", () => {
  it("cada linha = o preço oferta a oferta do carrinho; fora ficam as sem preço (contadas); avisos escritos à mão", async () => {
    const pv = await previewPromotion(admin, draft(), { now: NOW });
    const pelaOferta = new Map(pv.rows.map((r) => [r.offerId, r]));
    // 1) preço mostrado = preço que o carrinho calcularia (a regra única), para TODA linha
    for (const r of pv.rows) {
      const o = await db.productOffer.findUniqueOrThrow({ where: { id: r.offerId } });
      const ref = await resolveUnitPrice({ offerId: r.offerId, channelCode: "site", quantity: o.minQty, at: pv.at });
      expect([r.regularCents, r.currentCents, r.currentSource], r.offerId).toEqual([ref.regularPriceCents, ref.unitPriceCents, ref.source]);
    }
    // 2) quem tem preço entra; quem não tem fica de fora e conta
    for (const k of ["a", "b", "f", "g", "e100", "e1000", "d"]) expect(pelaOferta.has(ids[k]), k).toBe(true);
    for (const k of ["semPreco", "inativo"]) expect(pelaOferta.has(ids[k]), k).toBe(false);
    expect(pv.offersWithoutPrice).toBeGreaterThanOrEqual(2);
    expect(pv.warnings.map((w) => w.code)).toContain("without_price");
    // 3) valores escritos à mão (regra: promoção = regular − 10%)
    expect(pelaOferta.get(ids.a)).toMatchObject({ regularCents: 30000, currentCents: 30000, promoCents: 27000, willApply: true });
    expect(pelaOferta.get(ids.e100)).toMatchObject({ regularCents: 4975, promoCents: 4477 });          // 4975 − 498 (10% = 497,5, arredonda para cima)
    expect(pelaOferta.get(ids.e1000)).toMatchObject({ regularCents: 34935, promoCents: 31441 });          // 34935 − 3494 (10% = 3493,5)
    // a outra promoção (25%) dá preço menor no PCB: a nova não vale para ele, e o aviso diz isso
    expect(pelaOferta.get(ids.d)).toMatchObject({ regularCents: 35000, promoCents: 31500, willApply: false });
    expect(pelaOferta.get(ids.d)!.winnerNote).toContain("PCB 25%");
    // 4) avisos de "a promoção vence algo mais barato" (precedência estrita)
    const codes = pv.acks.map((x) => x.code);
    expect(codes).toContain(`tier:${ids.f}`);
    expect(codes).toContain(`wholesale:${ids.g}`);
    expect(codes).toContain(`promo_price:${ids.b}`);
    expect(pv.acks.find((x) => x.code === `tier:${ids.f}`)!.message).toContain("a partir de 1");        // a PRIMEIRA faixa (menor quantidade) mais barata que a promoção
    expect(codes).not.toContain(`tier:${ids.a}`);
    // 5) custo: simples com custo, simples sem custo (aviso) e kit pelas peças
    expect(pelaOferta.get(ids.a)).toMatchObject({ unitCostCents: 1000, profitCents: expect.any(Number) });
    expect(pelaOferta.get(ids.e100)!.unitCostCents).toBe(20);
    expect(pelaOferta.get(ids.g)!.unitCostCents).toBe(1000 * 10 + 20 * 100);                          // kit: soma das peças
    expect(pv.warnings.map((w) => w.code)).toContain(`no_cost:${ids.f}`);
    expect(pv.fingerprint).toMatch(/^[0-9a-f]{32}$/);
  });

  it("sem permissão de custo: nenhuma linha traz custo ou lucro (e nenhuma consulta de custo é feita)", async () => {
    const r = await countQueries(() => previewPromotion(semCusto, draft(), { now: NOW }));
    expect(r.result.showCost).toBe(false);
    for (const row of r.result.rows) expect([row.unitCostCents, row.profitCents, row.marginRatio]).toEqual([null, null, null]);
    expect(r.queries, "o contador precisa estar contando").toBeGreaterThan(0);
    expect(r.sql.some((q) => q.includes("product_cost_at"))).toBe(false);
  });

  it("a impressão digital é estável: a mesma prévia duas vezes dá a mesma impressão (o 'Publicar' confere ela)", async () => {
    const um = await previewPromotion(admin, draft(), { now: NOW });
    const dois = await previewPromotion(admin, draft(), { now: NOW });
    expect(dois.fingerprint).toBe(um.fingerprint);
    expect(dois.rows.map((r) => r.offerId)).toEqual(um.rows.map((r) => r.offerId));
  });

  it("CONSULTAS: número fixo — não cresce quando o catálogo ganha produtos (antes: ~8 por oferta)", async () => {
    const base = await countQueries(() => previewPromotion(admin, draft(), { now: NOW }));
    expect(base.queries, "o contador precisa estar contando (senão toda comparação abaixo passaria vazia)").toBeGreaterThan(0);
    const ofertas = base.result.rows.length;
    expect(ofertas).toBeGreaterThanOrEqual(7);
    // +30 produtos simples, cada um com uma oferta, preço e custo
    const cat = await db.category.findFirstOrThrow({});
    for (let n = 0; n < 30; n++) {
      const p = await db.product.create({ data: { sku: `ARQ29-${n}`, name: `Peça Arq29 ${n}`, slug: `peca-arq29-${n}`, categoryId: cat.id, status: "draft" } });
      const o = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, minQty: 1, qtyStep: 1, isDefault: true, isActive: true } });
      await preco(o.id, 1000 + n * 10);
      await setProductCost(admin, { productId: p.id, unitCostCents: 300 + n, note: "teste" });
    }
    const depois = await countQueries(() => previewPromotion(admin, draft(), { now: NOW }));
    expect(depois.result.rows.length).toBe(ofertas + 30);
    console.log(`[Arq29] prévia de promoção para a loja inteira: ${ofertas} ofertas → ${base.queries} consultas; ${ofertas + 30} ofertas → ${depois.queries} consultas`);
    expect(depois.queries, "o número de consultas não pode depender do tamanho do catálogo").toBeLessThanOrEqual(base.queries + 1);
    expect(depois.queries).toBeLessThanOrEqual(40);
  }, 120_000);
});
