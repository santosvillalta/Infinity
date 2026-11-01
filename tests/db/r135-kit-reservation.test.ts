/**
 * R-135 (docs/03-funcionalidades/R-135_KIT_RESERVA_PECAS.md) — kit de estoque pelas PEÇAS, no banco `_test`, escrito ANTES da
 * correção:
 *  - o orçamento com kit vira pedido, reserva as peças (não o kit) e o pagamento baixa as peças;
 *  - a reserva das peças trava as peças: uma transação que segura a última peça (reserva ainda não confirmada) e uma compra do kit
 *    ao mesmo tempo nunca terminam com a peça reservada acima do estoque (site e orçamento) — corrida DETERMINÍSTICA;
 *  - kit sem composição no orçamento é recusado com a mensagem do site.
 * Revisão do PR #78 (doc §7): a corrida espera a trava DA transação de apoio (falha se a compra não esperar) e afirma a recusa; a
 * composição do kit que muda no meio da compra (M-1); kit + a mesma peça avulsa (conferência agregada); "vender sem estoque" do
 * kit sim × da peça não (B-2).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setBundleItems, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { getStock, InsufficientStockError, physicalNeeds, recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { CheckoutBlockedError, placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus } from "@/modules/payments/payments.service";
import * as Q from "@/modules/quotes/quotes.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000001f5", email: "r135@x", name: "Admin R135", roles: ["admin"], permissions: [...roles.admin] };
const ADDR = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let pix = ""; let pcb = ""; let rcv = ""; let kit = ""; let kitOffer = ""; let kitRcv = ""; let kitRcvOffer = ""; let kitVazio = ""; let kitVazioOffer = "";
let n = 0;

/** Orçamento ACEITO pelo cliente com `qty` de uma oferta (frete R$ 20,00). */
async function orcamentoAceito(offerId: string, qty = 1) {
  const email = `r135.${++n}@exemplo.com`;
  const r = await Q.requestQuote({ name: "Cliente R135", email, phone: "11999994444", items: [{ offerId, quantity: qty }] });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 0, shippingCents: 2000, validUntil: new Date(Date.now() + 5 * 86_400_000) });
  await Q.changeQuoteStatus(admin, r.quoteId, "sent");
  await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: (await Q.quoteValuesFingerprintOf(r.quoteId))! }, { customerEmail: email }, { ip: `r135-${n}` });
  return { quoteId: r.quoteId, email };
}
const converter = (q: { quoteId: string; email: string }) => Q.convertQuoteToOrder(admin, q.quoteId, { name: "Cliente R135", email: q.email, phone: "11999994444", address: ADDR });
const compraSite = async (offerId: string) => {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, 1);
  return placeOrder(t, null, { name: "Cliente R135", email: `r135.site.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
};
const reservado = async (productId: string) => (await db.stockReservation.aggregate({ where: { productId, status: "active" }, _sum: { quantity: true } }))._sum.quantity ?? 0;

/**
 * Corrida determinística: uma transação RESERVA a última unidade da peça e só confirma depois que `contender` já começou (e, com a
 * correção, está esperando a trava da peça). Devolve o resultado do contender.
 */
async function comPecaSegura<T>(productId: string, contender: () => Promise<T>) {
  return segurando(async (tx) => {
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;   // quem reserva trava o produto antes (ordem única)
    await tx.stockReservation.create({ data: { productId, quantity: 1, expiresAt: new Date(Date.now() + 15 * 60_000) } });
  }, contender);
}
/** Quantas sessões do banco ATUAL esperam uma trava da sessão `pid`. */
const waitingOn = async (pid: number) => (await db.$queryRaw<{ n: number }[]>`
  SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND ${pid}::int = ANY(pg_blocking_pids(pid))`)[0]!.n;
/**
 * Uma transação de apoio faz `hold` e fica ABERTA; o `contender` começa e precisa ESPERAR uma trava dela (conferido pelo pid, no
 * banco atual — se não esperar, o teste falha: a corrida não foi exercitada); a transação de apoio confirma e o resultado volta.
 */
async function segurando<T>(hold: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<void>, contender: () => Promise<T>) {
  let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
  let signal!: (pid: number) => void; const holding = new Promise<number>((r) => { signal = r; });
  const holder = db.$transaction(async (tx) => {
    const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid()::int AS pid`;
    await hold(tx);
    signal(pid); await gate;
  }, { timeout: 30_000, maxWait: 10_000 });
  // se a transação de apoio cair antes de segurar, o teste falha na hora (sem esperar o prazo)
  const pid = await Promise.race([holding, holder.then((): number => { throw new Error("a transação de apoio terminou antes de segurar"); })]);
  let settled = false;
  const c = contender().then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e: e as Error })).finally(() => { settled = true; });
  let waited = false;
  for (let i = 0; i < 200 && !settled; i++) { if (await waitingOn(pid) > 0) { waited = true; break; } await new Promise((r) => setTimeout(r, 50)); }
  release(); await holder;
  const r = await c;
  if (!waited) throw new Error(`a compra não esperou a trava da transação de apoio (terminou com ok=${r.ok}${r.ok ? "" : `: ${r.e.message}`}) — a corrida não foi exercitada`);
  return r;
}

/** Publica um produto simples do seed (preço no site, foto, medidas) e devolve a oferta. */
async function publicar(sku: string) {
  const pr = await db.product.findUniqueOrThrow({ where: { sku }, include: { offers: true } });
  await db.product.update({ where: { id: pr.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: pr.offers[0].id, regularPriceCents: 9900 });
  if (!(await db.productImage.count({ where: { productId: pr.id } }))) await addImage(admin, pr.id, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pr.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  if (pr.status !== "active") await setProductStatus(admin, pr.id, "active");
  return pr.offers[0].id;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" } })).id;
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 100_000 });
  await recordMovement(admin, { productId: pcb, type: "in_", quantity: 100 });
  await recordMovement(admin, { productId: rcv, type: "in_", quantity: 1 });   // a ÚLTIMA peça da corrida
  const pub = async (sku: string, nome: string, bom: { componentProductId: string; quantity: number }[]) => {
    const k = await db.product.findUniqueOrThrow({ where: { sku }, include: { offers: true } });
    if (bom.length) await setBundleItems(admin, k.id, bom);
    await db.product.update({ where: { id: k.id }, data: { needsReview: false, name: nome } });
    await setChannelPrice(admin, { channelCode: "site", offerId: k.offers[0].id, regularPriceCents: 60000 });
    await addImage(admin, k.id, { url: "/u.jpg", alt: "f" });
    await updateProduct(admin, k.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    if (bom.length) await setProductStatus(admin, k.id, "active");
    else await db.product.update({ where: { id: k.id }, data: { status: "active" } });   // só no teste: kit sem composição "no ar"
    return { id: k.id, offer: k.offers[0].id };
  };
  ({ id: kit, offer: kitOffer } = await pub("KIT-MANUT-P39", "Kit R135 (pixels + PCB)", [{ componentProductId: pix, quantity: 100 }, { componentProductId: pcb, quantity: 1 }]));
  ({ id: kitRcv, offer: kitRcvOffer } = await pub("KIT-RCV-10", "Kit R135 (1 placa)", [{ componentProductId: rcv, quantity: 1 }]));
  ({ id: kitVazio, offer: kitVazioOffer } = await pub("KIT-PCB-P39-PENDENTE", "Kit R135 sem composição", []));
  await db.setting.upsert({ where: { key: "store.origin_zip" }, create: { key: "store.origin_zip", value: "01001-000", type: "string", group: "loja", label: "CEP" }, update: { value: "01001-000" } });
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
}, 180_000);
// cada corrida termina com a peça livre de novo, mesmo se uma asserção falhar
afterEach(async () => { if (rcv) await db.stockReservation.updateMany({ where: { productId: rcv, status: "active" }, data: { status: "released" } }); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-135 — orçamento com kit de estoque pelas peças", () => {
  it("vira pedido, reserva as PEÇAS (não o kit) e o pagamento baixa as peças", async () => {
    const antes = { pix: (await getStock(pix)).onHand, pcb: (await getStock(pcb)).onHand };
    const o = await converter(await orcamentoAceito(kitOffer, 2));
    const res = await db.stockReservation.findMany({ where: { orderId: o.orderId, status: "active" }, select: { productId: true, quantity: true } });
    expect(res.map((r) => [r.productId, r.quantity]).sort()).toEqual([[pix, 200], [pcb, 2]].sort());
    expect(res.some((r) => r.productId === kit)).toBe(false);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `r135-${o.orderId}` } });
    await applyPaymentStatus(p.id, "approved", { source: "manual" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await getStock(pix)).onHand).toBe(antes.pix - 200);
    expect((await getStock(pcb)).onHand).toBe(antes.pcb - 2);
  });

  it("sem peça suficiente: recusado, sem pedido", async () => {
    const q = await orcamentoAceito(kitOffer, 500);   // 500 PCBs > 100 em estoque
    // revisão do PR #78 (B-6): a recusa diz QUAL peça falta (a equipe sabe o que repor)
    await expect(converter(q)).rejects.toThrow(/PCB-P39.*estoque insuficiente|estoque insuficiente.*PCB-P39/i);
    expect(await db.order.count({ where: { quoteId: q.quoteId } })).toBe(0);
  });

  it("kit sem composição: recusado com a mensagem do site (composição do kit não confirmada)", async () => {
    const q = await orcamentoAceito(kitVazioOffer, 1);
    await expect(converter(q)).rejects.toThrow(/composição do kit não confirmada/i);
    expect(await db.order.count({ where: { quoteId: q.quoteId } })).toBe(0);
    void kitVazio; void kitRcv;   // ids guardados para depurar; o teste usa as ofertas
  });
});

describe("R-135 — a reserva das peças trava as peças (corrida determinística)", () => {
  it("site: a última peça segura por outra reserva ainda não confirmada → a compra do kit é recusada; nunca acima do estoque", async () => {
    const r = await comPecaSegura(rcv, () => compraSite(kitRcvOffer));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.e.message).toMatch(/não está mais disponível em estoque/i);   // a conferência do item (kit = mínimo das peças)
    expect(await reservado(rcv)).toBeLessThanOrEqual((await getStock(rcv)).onHand);
  });

  it("orçamento: a mesma corrida na conversão → recusada; nunca acima do estoque", async () => {
    const q = await orcamentoAceito(kitRcvOffer, 1);
    const r = await comPecaSegura(rcv, () => converter(q));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.e.message).toMatch(/estoque insuficiente/i);
    expect(await reservado(rcv)).toBeLessThanOrEqual((await getStock(rcv)).onHand);
    expect(await db.order.count({ where: { quoteId: q.quoteId } })).toBe(0);
  });
});

describe("revisão do PR #78 — composição, conferência agregada e vender sem estoque", () => {
  it("M-1: uma peça entra no kit NO MEIO da compra → a compra é recusada (a composição é relida sob a trava); nada reservado", async () => {
    const r = await segurando(async (tx) => {
      await tx.bundleItem.create({ data: { bundleProductId: kit, componentProductId: rcv, quantity: 1 } });   // a edição do dono, sem confirmar
    }, () => compraSite(kitOffer));
    try {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.e.message).toMatch(/composição de um kit mudou/i);
      expect(await reservado(rcv)).toBe(0);
    } finally { await db.bundleItem.deleteMany({ where: { bundleProductId: kit, componentProductId: rcv } }); }
  });

  it("kit + a MESMA peça avulsa: cada item cabe sozinho, a soma não → recusado pela conferência agregada; sem pedido", async () => {
    const rcvOffer = await publicar("RCV-MRV412");
    const t = Cart.newCartToken(); await Cart.addItem(t, null, kitRcvOffer, 1); await Cart.addItem(t, null, rcvOffer, 1);
    const email = `r135.agregado.${++n}@exemplo.com`;
    const e = await placeOrder(t, null, { name: "Cliente R135", email, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" }).then(() => null, (x: unknown) => x as Error);
    expect(e).toBeInstanceOf(InsufficientStockError);
    expect(await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: email } } })).toBe(0);
    expect(await reservado(rcv)).toBe(0);
  });

  it("B-2: o kit vende sem estoque mas a PEÇA não → recusado com mensagem clara (nunca o erro cru do banco)", async () => {
    await db.product.update({ where: { id: kitRcv }, data: { allowBackorder: true } });
    try {
      // R-188: o carrinho segue a regra da peça — já recusa ao adicionar 2 placas (> 1 em estoque), com o teto
      await expect(Cart.addItem(Cart.newCartToken(), null, kitRcvOffer, 2)).rejects.toThrow(/Só temos estoque para 1 unidade/);
      // item que já estava no carrinho (gravado antes da mudança): o pedido recusa sem gravar nada. A recusa da reserva por
      // `InsufficientStockError` (a 2ª barreira, sob a trava) está provada em docs/evidence/r188/before.log
      const t = Cart.newCartToken();
      const c = await db.cart.create({ data: { sessionToken: t, expiresAt: new Date(Date.now() + 86_400_000) } });
      await db.cartItem.create({ data: { cartId: c.id, offerId: kitRcvOffer, productId: kitRcv, quantity: 2 } });
      const e = await placeOrder(t, null, { name: "Cliente R135", email: `r135.backorder.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" })
        .then(() => null, (x: unknown) => x as Error);
      expect(e).toBeInstanceOf(CheckoutBlockedError);
      expect(e!.message).toMatch(/Esta quantidade não está mais disponível/);
      expect(await reservado(rcv)).toBe(0);
    } finally { await db.product.update({ where: { id: kitRcv }, data: { allowBackorder: false } }); }
  });
});

describe("revisão do PR #78 (2ª) — B-1n: toda gravação da composição espera a trava do kit", () => {
  it("esvaziar a composição (remover a última peça) ESPERA a trava do kit que a compra segura", async () => {
    const antes = await db.bundleItem.findMany({ where: { bundleProductId: kitRcv }, select: { componentProductId: true, quantity: true } });
    try {
      // a transação de apoio faz o papel da compra: trava o kit; a edição do dono (esvaziar) tem de ESPERAR
      const r = await segurando(async (tx) => { await tx.$queryRaw`SELECT id FROM products WHERE id = ${kitRcv}::uuid FOR UPDATE`; },
        () => setBundleItems(admin, kitRcv, []));
      expect(r.ok).toBe(true);
    } finally { await setBundleItems(admin, kitRcv, antes); }
  });

  it("kit sem composição na reserva: a mensagem não traz caminho de documento interno (pode chegar ao cliente)", async () => {
    const e = await db.$transaction((tx) => physicalNeeds(tx, [{ productId: kitVazio, baseUnits: 1 }])).then(() => null, (x: unknown) => x as Error);
    expect(e?.message).toMatch(/composição do kit não confirmada/i);
    expect(e?.message).not.toMatch(/docs\//);
  });
});
