/**
 * R-237 P1 (docs/03-funcionalidades/COPIAR_DADOS_ENVIO.md) — leitura do peso/medidas por item do pedido para o quadro "Dados para a etiqueta":
 * usa a MESMA regra do frete (`offerPackage`), é só leitura e exige permissão de leitura de pedidos. Dados inventados.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import * as H from "./helpers/stage25";
import { ForbiddenError } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { orderLabelVolumes } from "@/modules/orders/shipment-label.service";
import { offerPackage } from "@/modules/shipping/offer-package";
import { buildLabelData } from "@/modules/orders/shipment-label-data";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Cart from "@/modules/cart/cart.service";

const semLeitura: SessionUser = { ...H.admin, id: "00000000-0000-4000-8000-0000000004ff", roles: ["x"], permissions: (roles.admin as readonly string[]).filter((p) => p !== "orders.read") as SessionUser["permissions"] };
let orderId = ""; let itemId = "";

beforeAll(async () => {
  await truncateAll(); await H.setupStore();
  const c = await H.customer("label@exemplo.test");
  const o = await H.orderFor(c, "label@exemplo.test", "paid", 2);
  orderId = o.orderId;
  itemId = (await db.orderItem.findFirstOrThrow({ where: { orderId } })).id;
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("orderLabelVolumes", () => {
  it("devolve o volume pela MESMA regra do frete (peso da peça × unidades da opção, medidas da peça)", async () => {
    const r = await orderLabelVolumes(H.admin, orderId);
    const offer = await db.productOffer.findUniqueOrThrow({ where: { id: H.ctx.off100 }, include: { product: true } });
    const esperado = offerPackage(offer)!;
    expect(r[itemId]).toEqual({ weightGrams: esperado.weightGrams, heightMm: esperado.heightMm, widthMm: esperado.widthMm, lengthMm: esperado.lengthMm });
    expect(r[itemId]!.weightGrams).toBe(2 * 100);
  });
  it("usa o pacote da opção quando existe", async () => {
    await db.productOffer.update({ where: { id: H.ctx.off100 }, data: { packageWeightGrams: 90, packageHeightMm: 50, packageWidthMm: 100, packageLengthMm: 150 } });
    try { expect((await orderLabelVolumes(H.admin, orderId))[itemId]).toEqual({ weightGrams: 90, heightMm: 50, widthMm: 100, lengthMm: 150 }); }
    finally { await db.productOffer.update({ where: { id: H.ctx.off100 }, data: { packageWeightGrams: null, packageHeightMm: null, packageWidthMm: null, packageLengthMm: null } }); }
  });
  it("produto sem peso e medidas: null (a tela avisa; nunca inventa)", async () => {
    const antes = await db.product.findUniqueOrThrow({ where: { id: H.ctx.productId } });
    await db.product.update({ where: { id: H.ctx.productId }, data: { weightGrams: null } });
    try { expect((await orderLabelVolumes(H.admin, orderId))[itemId]).toBeNull(); }
    finally { await db.product.update({ where: { id: H.ctx.productId }, data: { weightGrams: antes.weightGrams } }); }
  });
  it("opção apagada do pedido (offerId nulo): null", async () => {
    await db.orderItem.update({ where: { id: itemId }, data: { offerId: null } });
    try { expect((await orderLabelVolumes(H.admin, orderId))[itemId]).toBeNull(); }
    finally { await db.orderItem.update({ where: { id: itemId }, data: { offerId: H.ctx.off100 } }); }
  });
  it("quem não pode ler pedidos é recusado; pedido que não existe também", async () => {
    await expect(orderLabelVolumes(semLeitura, orderId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(orderLabelVolumes(H.admin, "00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(NotFoundError);
  });
  it("só lê: nada é gravado (pedido, itens e auditoria iguais)", async () => {
    const antes = [await db.order.findUniqueOrThrow({ where: { id: orderId } }), await db.auditLog.count()];
    await orderLabelVolumes(H.admin, orderId);
    expect([await db.order.findUniqueOrThrow({ where: { id: orderId } }), await db.auditLog.count()]).toEqual(antes);
  });
});

/** Monta o quadro como a página do pedido: com o que está GRAVADO no pedido (customerSnapshot, shippingAddress, itens e volumes lidos pelo serviço). */
async function quadroDoPedido(id: string) {
  const o = await db.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
  const vol = await orderLabelVolumes(H.admin, id);
  return buildLabelData({
    customer: o.customerSnapshot as { name?: string; email?: string; phone?: string; document?: string | null }, address: o.shippingAddress as Record<string, string>,
    service: null, shippingCents: o.shippingCents,
    items: o.items.map((i) => ({ productId: i.productId, name: i.nameSnapshot, offerLabel: i.offerLabelSnapshot, quantity: i.quantity, totalCents: i.totalCents, volume: vol[i.id] ?? null })),
  });
}
const campo = (d: ReturnType<typeof buildLabelData>, id: string) => d.groups.flatMap((g) => g.fields).find((f) => f.id === id);
async function pedidoCom(recipient: string | undefined, qty: number) {
  const c = await H.customer(`dest${Math.random().toString(36).slice(2, 8)}@exemplo.test`);
  const t = Cart.newCartToken(); await Cart.addItem(t, null, H.ctx.off100, qty);
  const o = await placeOrder(t, c, { name: "Compradora Teste", email: "compradora@exemplo.test", phone: "+55 (11) 91234-5678",
    address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP", ...(recipient !== undefined ? { recipient } : {}) }, shippingOptionId: "internal_table:table" });
  return o.orderId;
}

describe("quadro montado com um pedido REAL (revisão r275)", () => {
  it("outra pessoa recebe: o nome é o de quem recebe; documento, telefone e e-mail marcados como do comprador; aviso presente", async () => {
    const d = await quadroDoPedido(await pedidoCom("Recebedor Diferente", 1));
    expect(campo(d, "name")?.value).toBe("Recebedor Diferente");
    expect(d.text).not.toContain("Compradora Teste");
    expect(d.recipientIsOtherPerson).toBe(true);
    expect(d.warnings.map((w) => w.id)).toContain("other-recipient");
    expect(campo(d, "phone")?.note).toMatch(/comprador/i);
  });
  it("sem recebedor informado: nome do comprador, sem aviso por causa disso", async () => {
    const d = await quadroDoPedido(await pedidoCom(undefined, 1));
    expect(campo(d, "name")?.value).toBe("Compradora Teste"); expect(d.recipientIsOtherPerson).toBe(false);
    expect(d.warnings.map((w) => w.id)).not.toContain("other-recipient");
  });
  it("mesmo nome escrito de outro jeito: não é outra pessoa", async () => {
    const d = await quadroDoPedido(await pedidoCom("COMPRADORA  teste", 1));
    expect(d.recipientIsOtherPerson).toBe(false);
  });
  it("quantidade maior que 1: o volume traz a quantidade e a soma (peso de cada × quantidade) bate com o peso total do frete", async () => {
    const id = await pedidoCom(undefined, 3);
    const d = await quadroDoPedido(id);
    expect(campo(d, "vol1-qty")?.value).toBe("3");
    const cada = Number(campo(d, "vol1-weight")!.value);
    expect(cada * 3).toBe(d.totalWeightGrams);
    expect(d.totalWeightGrams).toBe(3 * 100 * 2);   // 3 pacotes de 100 peças de 2 g (cadastro do cenário)
  });
  it("telefone +55 gravado no pedido sai com 11 números e sem aviso de telefone", async () => {
    const d = await quadroDoPedido(await pedidoCom(undefined, 1));
    expect(campo(d, "phone")?.value).toBe("11912345678");
    expect(d.warnings.map((w) => w.id)).not.toContain("bad-phone");
  });
});
