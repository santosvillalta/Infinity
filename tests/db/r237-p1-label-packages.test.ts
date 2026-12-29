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
