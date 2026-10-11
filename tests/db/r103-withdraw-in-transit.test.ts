/**
 * R-103 — desistir pelo site com o pedido a caminho (lei: CDC art. 49; Decreto 7.962 art. 5º §1º). Opção A (coordenação,
 * 11/10): vira uma DEVOLUÇÃO "pedida antes da entrega", com o selo de arrependimento; texto sem prometer "recusar a entrega";
 * frete de volta pela loja. Ver docs/03-funcionalidades/R-103_DESISTENCIA_A_CAMINHO.md.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus } from "@/modules/payments/payments.service";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import { addOwnedOrder, parseOwnedOrders } from "@/modules/orders/order-access";
import * as AS from "@/modules/after-sales/after-sales.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";

const mailer = new ConsoleEmailSender();
const ADDR = { zip: "04567-000", street: "Rua do Comprador", number: "77", district: "Centro", city: "São Paulo", state: "SP" };
const grant = (orderId: string) => ({ ownedOrderIds: parseOwnedOrders(addOwnedOrder(undefined, orderId)) });
// decisão do dono (11/10, F = opção 2): o estorno sai QUANDO O PRODUTO VOLTAR — o texto diz isso
const TEXTO = "Registramos sua desistência. Quando o pedido chegar, você pode devolvê-lo sem custo; a equipe envia as instruções por e-mail. O valor integral é devolvido assim que o produto voltar à loja; a equipe confirma o estorno por e-mail.";

/** Conta CONFIRMADA (com senha). */
async function account(email: string) {
  return (await db.customer.create({ data: { email, name: "Dona da Conta", isGuest: false, passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$teste$teste", emailVerifiedAt: new Date() } })).id;
}
/** Checkout real; `customerId` = sessão (null = sem conta). Pago e ENVIADO (a caminho); `delivered` = entregue. */
async function inTransit(email: string, customerId: string | null, delivered = false) {
  const token = Cart.newCartToken(); await Cart.addItem(token, null, ctx.off100, 1);
  const o = await placeOrder(token, customerId, { name: "Quem Comprou", email, phone: "11933334444", address: ADDR, shippingOptionId: "internal_table:table" });
  const { totalCents } = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: totalCents, externalId: `r103-${o.orderId}` } });
  await applyPaymentStatus(p.id, "approved", { source: "manual" });
  await changeOrderStatus(admin, o.orderId, "preparing");
  await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `R103${o.orderNumber}BR`, markShipped: true });
  if (delivered) await changeOrderStatus(admin, o.orderId, "delivered");
  return o;
}
const desistir = (orderId: string, access = grant(orderId), reason = "changed_mind") => AS.createAfterSalesRequestFromOrderLink(access, orderId, { type: "return", reason });

beforeAll(async () => { await truncateAll(); await setupStore(); setEmailSenderForTests(mailer); });
beforeEach(() => { mailer.sent.length = 0; });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-103 — desistir com o pedido a caminho", () => {
  it("sem conta, pela página do pedido: o botão aparece, a desistência é registrada e o e-mail traz o texto definido (sem \"recusar\")", async () => {
    const email = "r103-visitante@exemplo.com";
    const o = await inTransit(email, null);
    const v = await AS.orderLinkAfterSalesView(grant(o.orderId), o.orderId);
    expect(v!.ret).toMatchObject({ allowed: true, beforeDelivery: true });
    expect(v!.cancel.allowed).toBe(false);
    const r = await desistir(o.orderId);
    expect(r).toMatchObject({ status: "created", beforeDelivery: true });
    const m = mailer.sent.filter((x) => x.to === email).at(-1);
    expect(m?.text).toContain(TEXTO);
    expect(m?.text).not.toMatch(/recus/i);
    // ajuste do dono (a): a solicitação vista pelo cliente sabe que é desistência A CAMINHO (para o "Como fazer a devolução")
    const depois = await AS.orderLinkAfterSalesView(grant(o.orderId), o.orderId);
    expect(depois!.requests.find((x) => x.id === r.id)).toMatchObject({ type: "return", active: true, beforeDelivery: true });
  });

  it("pela conta (pedido feito com ela): também; clique duplo devolve a MESMA solicitação", async () => {
    const email = "r103-conta@exemplo.com"; const id = await account(email);
    const o = await inTransit(email, id);
    const [a, b] = await Promise.all([1, 2].map(() => AS.createAfterSalesRequest(id, { orderNumber: String(o.orderNumber), type: "return", reason: "changed_mind" })));
    expect(new Set([a.id, b.id]).size).toBe(1);
    expect([a.beforeDelivery, b.beforeDelivery]).toEqual([true, true]);            // a que já existia também volta marcada
    expect(await db.afterSalesRequest.count({ where: { orderId: o.orderId, type: "return" } })).toBe(1);
  });

  it("permissão de OUTRO pedido não serve (\"pedido inexistente\"); nada é criado", async () => {
    const a = await inTransit("r103-a@exemplo.com", null); const b = await inTransit("r103-b@exemplo.com", null);
    await expect(desistir(a.orderId, grant(b.orderId))).rejects.toThrow(/Pedido/);
    expect(await db.afterSalesRequest.count({ where: { orderId: a.orderId } })).toBe(0);
  });

  it("a caminho, motivo que só existe depois de receber (danificado, produto diferente) ou troca é recusado; nada é criado", async () => {
    const o = await inTransit("r103-motivo@exemplo.com", null);
    for (const reason of ["damaged", "wrong_product", "exchange"]) {
      await expect(AS.createAfterSalesRequestFromOrderLink(grant(o.orderId), o.orderId, { type: "return", reason })).rejects.toThrow(/motivo da lista/);
    }
    expect(await db.afterSalesRequest.count({ where: { orderId: o.orderId } })).toBe(0);
    const v = await AS.orderLinkAfterSalesView(grant(o.orderId), o.orderId);
    expect(v!.ret).toMatchObject({ allowed: true, beforeDelivery: true });       // continua podendo desistir com motivo válido
    // os motivos de desistência são aceitos (cada pedido aceita uma devolução ativa: um pedido por motivo)
    for (const reason of ["incompatible", "other"]) {
      const p = await inTransit(`r103-motivo-${reason}@exemplo.com`, null);
      expect(await desistir(p.orderId, grant(p.orderId), reason)).toMatchObject({ status: "created", beforeDelivery: true });
    }
  });

  it("revisão do PR #48 (M-1): pedido a caminho que foi ESTORNADO não oferece desistência nem fala em \"Desistir\"", async () => {
    const o = await inTransit("r103-estornado@exemplo.com", null);
    // o estado que o estorno confirmado deixa (`reconcileOrderForPayment`: enviado → estornado); o envio continua "postado"
    await db.order.update({ where: { id: o.orderId }, data: { status: "refunded" } });
    const v = await AS.orderLinkAfterSalesView(grant(o.orderId), o.orderId);
    expect(v!.ret.allowed).toBe(false);
    expect(v!.ret.beforeDelivery).toBeFalsy();
    expect(v!.cancel.reason ?? "").not.toMatch(/Desistir/);
    await expect(desistir(o.orderId)).rejects.toThrow();
    expect(await db.afterSalesRequest.count({ where: { orderId: o.orderId } })).toBe(0);
  });

  it("revisão do PR #48 (M-2): entregue pelo RASTREIO (pedido ainda \"enviado\") → devolução normal, sem marca nem e-mail de desistência, mesmo depois que a equipe confirma a entrega", async () => {
    const troca = await inTransit("r103-rastreio-troca@exemplo.com", null);
    const desist = await inTransit("r103-rastreio-desist@exemplo.com", null);
    for (const o of [troca, desist]) await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { status: "delivered", deliveredAt: new Date(Date.now() - 60_000) } });
    const v = await AS.orderLinkAfterSalesView(grant(troca.orderId), troca.orderId);
    expect(v!.ret).toMatchObject({ allowed: true }); expect(v!.ret.beforeDelivery).toBeFalsy();
    const r1 = await desistir(troca.orderId, grant(troca.orderId), "exchange");
    const r2 = await desistir(desist.orderId, grant(desist.orderId), "changed_mind");
    expect([r1.beforeDelivery, r2.beforeDelivery]).toEqual([false, false]);
    for (const email of ["r103-rastreio-troca@exemplo.com", "r103-rastreio-desist@exemplo.com"]) {
      const m = mailer.sent.filter((x) => x.to === email).at(-1);
      expect(m?.subject).not.toMatch(/desistência/i);
      expect(m?.text).not.toContain(TEXTO);
    }
    for (const o of [troca, desist]) await changeOrderStatus(admin, o.orderId, "delivered");   // a equipe confirma depois
    const list = await AS.listAfterSales(admin, {});
    for (const id of [r1.id, r2.id]) {
      expect(list.items.find((i) => i.id === id)).toMatchObject({ beforeDelivery: false });
      expect(await AS.getAfterSales(admin, id)).toMatchObject({ beforeDelivery: false });
    }
    // revisão do delta (B-1): o cliente também vê a devolução comum SEM a marca (sem "Como fazer a devolução" da desistência)
    for (const [o, r] of [[troca, r1], [desist, r2]] as const) {
      expect((await AS.orderLinkAfterSalesView(grant(o.orderId), o.orderId))!.requests.find((x) => x.id === r.id)).toMatchObject({ beforeDelivery: false });
    }
  });

  it("painel: \"pedida antes da entrega\" + selo de arrependimento; continua marcada depois que o pedido é entregue; devolução depois da entrega não é marcada", async () => {
    const antes = await inTransit("r103-painel@exemplo.com", null);
    const r1 = await desistir(antes.orderId);
    await changeOrderStatus(admin, antes.orderId, "delivered");                          // o pedido chega depois da desistência
    const depois = await inTransit("r103-normal@exemplo.com", null, true);
    const r2 = await desistir(depois.orderId);
    const list = await AS.listAfterSales(admin, {});
    const row = (id: string) => list.items.find((i) => i.id === id)!;
    expect(row(r1.id)).toMatchObject({ beforeDelivery: true, withdrawal: true });
    expect(row(r2.id)).toMatchObject({ beforeDelivery: false });
    expect(await AS.getAfterSales(admin, r1.id)).toMatchObject({ beforeDelivery: true });
    // revisão do delta (B-1): na visão do cliente, a mesma regra — marcada mesmo depois da entrega; a devolução pós-entrega, não
    const cliente = async (o: { orderId: string }, id: string) => (await AS.orderLinkAfterSalesView(grant(o.orderId), o.orderId))!.requests.find((x) => x.id === id);
    expect(await cliente(antes, r1.id)).toMatchObject({ beforeDelivery: true });
    expect(await cliente(depois, r2.id)).toMatchObject({ beforeDelivery: false });
  });
});
