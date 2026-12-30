import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement, getStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import * as Orders from "@/modules/orders/orders.service";
import { setEmailSenderForTests, sendOrderEmail } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import { ResendEmailSender } from "@/integrations/email/resend/resend-sender";
import type { PaymentGateway, PaymentResult, PaymentStatusResult } from "@/modules/payments/ports/payment-gateway";
import type { PaymentStatus } from "@/generated/prisma/enums";

// nota fiscal sob pedido (revisão do PR #35, MÉDIA-2): as configurações da loja fora do ar não podem calar o "Pedido recebido"
const contactDown = vi.hoisted(() => ({ on: false }));
vi.mock("@/modules/settings/store-contact", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/settings/store-contact")>();
  return { ...actual, storeContact: async () => { if (contactDown.on) throw new Error("configurações fora do ar"); return actual.storeContact(); } };
});

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000009", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const estoque: SessionUser = { ...admin, roles: ["estoque"], permissions: [...roles.estoque] };
const financeiro: SessionUser = { ...admin, roles: ["financeiro"], permissions: [...roles.financeiro] };
const T = () => Cart.newCartToken();
const DADOS = { name: "Cliente Pedido", email: "pedido@exemplo.com", phone: "11999995555",
  address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };

class FakeGateway implements PaymentGateway {
  id = "mercadopago"; status: PaymentStatus = "approved";
  isConfigured() { return true; }
  async createPayment(): Promise<PaymentResult> { return { externalId: `mp-${Math.random().toString(36).slice(2)}`, status: this.status }; }
  async getPayment(externalId: string): Promise<PaymentStatusResult> { return { externalId, status: this.status }; }
  async refund(externalId: string, amountCents?: number) { return { externalId, refundedCents: amountCents ?? 0, status: (amountCents != null ? "partially_refunded" : "refunded") as PaymentStatus }; }
  async listRefunds() { return []; }
  async findPaymentsByReference() { return []; }
  async cancel() {}
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null }; }
}
const fake = new FakeGateway();
// R-241 B-2: o aviso de "pagamento aprovado" passa pela fila, que NÃO finge envio com o remetente de console; remetente de teste que guarda as mensagens
const mailer = Object.assign(new ConsoleEmailSender(), { id: "teste" });
let pix = ""; let off100 = "";

async function novoPedido(email: string, pagar = true) {
  const t = T(); await Cart.addItem(t, null, off100, 2);
  const o = await placeOrder(t, null, { ...DADOS, email });
  if (pagar) await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  return o;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1_000_000 });
  await setProductStatus(admin, pix, "active");
  Pay.setGatewayForTests(fake); setEmailSenderForTests(mailer);
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("Etapa 15 — pedidos", () => {
  it("listagem e contadores exigem orders.read; filtros por status, número, e-mail e SKU", async () => {
    await novoPedido("lista1@exemplo.com");
    await novoPedido("lista2@exemplo.com", false);
    await expect(Orders.listOrders(estoque, {})).rejects.toThrow(ForbiddenError);
    const todos = await Orders.listOrders(atend, {});
    expect(todos.total).toBeGreaterThanOrEqual(2);
    expect(typeof todos.items[0].number).toBe("string"); // BigInt serializável
    const pagos = await Orders.listOrders(admin, { status: "paid" });
    expect(pagos.items.every((o) => o.status === "paid")).toBe(true);
    const porEmail = await Orders.listOrders(admin, { q: "lista2@exemplo.com" });
    expect(porEmail.total).toBe(1);
    const porNumero = await Orders.listOrders(admin, { q: todos.items[0].number });
    expect(porNumero.total).toBe(1);
    expect((await Orders.listOrders(admin, { q: "PIX-P39-OUT" })).total).toBeGreaterThanOrEqual(2);
    expect((await Orders.listOrders(admin, { q: "nao-existe@x.com" })).total).toBe(0);
    const counters = await Orders.orderCounters(admin);
    expect(counters.paid).toBeGreaterThanOrEqual(1);
    expect(counters.awaiting_payment).toBeGreaterThanOrEqual(1);
  });

  it("detalhe traz itens, pagamento, histórico; custo só para quem tem permissão", async () => {
    const o = await novoPedido("detalhe@exemplo.com");
    const comCusto = await Orders.getOrder(financeiro, o.orderId);
    expect(comCusto.items[0].unitCostSnapshotCents).toBe(10);
    expect(comCusto.canSeeCost).toBe(true);
    expect(comCusto.payments[0].status).toBe("approved");
    expect(comCusto.history.length).toBeGreaterThan(0);
    const semCusto = await Orders.getOrder(atend, o.orderId);
    expect(semCusto.items[0].unitCostSnapshotCents).toBeNull();
    expect(semCusto.canSeeCost).toBe(false);
    await expect(Orders.getOrder(admin, crypto.randomUUID())).rejects.toThrow(/não encontrad/i);
  });

  it("transição respeita a máquina de estados, é idempotente e exige orders.status", async () => {
    const o = await novoPedido("fluxo@exemplo.com");
    await expect(Orders.changeOrderStatus(estoque, o.orderId, "preparing")).rejects.toThrow(ForbiddenError);
    expect(await Orders.changeOrderStatus(atend, o.orderId, "preparing")).toMatchObject({ changed: true });
    expect(await Orders.changeOrderStatus(atend, o.orderId, "preparing")).toMatchObject({ changed: false }); // idempotente
    // pular etapa não é permitido: shipped exige expedição registrada
    await expect(Orders.changeOrderStatus(atend, o.orderId, "shipped")).rejects.toThrow(/expedição/i);
    // paid/cancelled/refunded não são movidos à mão
    for (const s of ["paid", "cancelled", "refunded"] as const) {
      await expect(Orders.changeOrderStatus(admin, o.orderId, s)).rejects.toThrow(/fluxo de pagamento/i);
    }
    expect(await db.auditLog.count({ where: { action: "order.status.preparing", entityId: o.orderId } })).toBe(1);
  });

  it("transição inválida a partir de pedido não pago é recusada", async () => {
    const o = await novoPedido("naopago@exemplo.com", false);
    await expect(Orders.changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(/Não é possível ir de/);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
  });

  it("expedição (M-2 da revisão de 17/10): recusa isca de golpe na transportadora, no serviço e no código — nada é gravado nem enviado", async () => {
    const o = await novoPedido("envio-golpe@exemplo.com");
    await Orders.changeOrderStatus(atend, o.orderId, "preparing");
    const iscas = [
      { provider: "Correios - taxa pendente", serviceName: "pague em correios-taxa.com.br ou (11) 91234-5678" },
      { provider: "https://golpe.example/pagar", serviceName: "PAC" },
      { provider: "correios", serviceName: "PAC", trackingCode: "BR123 pague a taxa: www.correios-taxa.com" },
      { provider: "correios\nPague a taxa", serviceName: "PAC" },
    ];
    for (const raw of iscas) await expect(Orders.registerShipment(atend, o.orderId, { ...raw, markShipped: true }), JSON.stringify(raw)).rejects.toThrow();
    expect(await db.shipment.count({ where: { orderId: o.orderId } })).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("preparing");
  });

  it("expedição: registra transportadora/rastreio, é idempotente, guarda custo interno e permite marcar enviado", async () => {
    const o = await novoPedido("envio@exemplo.com");
    await Orders.changeOrderStatus(atend, o.orderId, "preparing");
    await expect(Orders.registerShipment(estoque, o.orderId, { provider: "correios", serviceName: "PAC" })).rejects.toThrow(ForbiddenError);
    const s1 = await Orders.registerShipment(atend, o.orderId, { provider: "correios", serviceName: "PAC" });
    expect(s1.status).toBe("label_created");
    const s2 = await Orders.registerShipment(atend, o.orderId, { provider: "correios", serviceName: "PAC", trackingCode: "AA123456789BR", costCents: 2500, markShipped: true });
    expect(s2.id).toBe(s1.id); // atualiza, não duplica
    expect(s2.status).toBe("posted"); expect(s2.costCents).toBe(2500);
    expect(await db.shipment.count({ where: { orderId: o.orderId } })).toBe(1);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.status).toBe("shipped"); expect(order.shippedAt).not.toBeNull();
    expect(await Orders.changeOrderStatus(atend, o.orderId, "delivered")).toMatchObject({ changed: true });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).deliveredAt).not.toBeNull();
    // pedido não pago não pode ser expedido
    const np = await novoPedido("semexpedir@exemplo.com", false);
    await expect(Orders.registerShipment(admin, np.orderId, { provider: "correios", serviceName: "PAC" })).rejects.toThrow(/pagos/i);
  });

  it("e-mails transacionais são idempotentes por pedido e tipo, e não vazam dado interno", async () => {
    const o = await novoPedido("email@exemplo.com");
    const enviados = mailer.sent.filter((m) => m.to === "email@exemplo.com");
    expect(enviados.map((m) => m.subject).some((s) => /recebido/i.test(s))).toBe(true);
    expect(enviados.map((m) => m.subject).some((s) => /aprovado/i.test(s))).toBe(true);
    const repetido = await sendOrderEmail(o.orderId, "payment_approved");
    expect(repetido).toMatchObject({ sent: false, reason: "já enviado" });
    expect(mailer.sent.filter((m) => m.to === "email@exemplo.com" && /aprovado/i.test(m.subject))).toHaveLength(1);
    const corpo = enviados.map((m) => `${m.html}${m.text}`).join(" ");
    for (const k of ["custo", "margem", "unitCost", "gateway", "idempotency"]) expect(corpo.toLowerCase()).not.toContain(k.toLowerCase());
    expect(corpo).toContain("R$"); // valor pago aparece
    // envio no status enviado inclui o rastreio informado
    await Orders.changeOrderStatus(atend, o.orderId, "preparing");
    await Orders.registerShipment(atend, o.orderId, { provider: "correios", serviceName: "PAC", trackingCode: "BB999888777BR", markShipped: true });
    expect(mailer.sent.at(-1)!.text).toContain("BB999888777BR");
    expect(await db.auditLog.count({ where: { entityId: o.orderId, action: "email.sent.order_shipped" } })).toBe(1);
  });

  it("falha no envio de e-mail não derruba a operação nem marca como enviado", async () => {
    const quebrado = new ResendEmailSender("chave", "a@b.com", (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch);
    setEmailSenderForTests(quebrado);
    const o = await novoPedido("falhaemail@exemplo.com");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid"); // pedido seguiu normal
    expect(await db.auditLog.count({ where: { entityId: o.orderId, action: "email.failed" } })).toBeGreaterThanOrEqual(1);
    expect(await db.auditLog.count({ where: { entityId: o.orderId, action: "email.sent.order_placed" } })).toBe(0);
    setEmailSenderForTests(mailer);
    // e depois pode ser reenviado
    expect((await sendOrderEmail(o.orderId, "order_placed")).sent).toBe(true);
  });

  it("\"Pedido recebido\" leva a nota fiscal sob pedido com o WhatsApp configurado; com as configurações fora do ar, sai mesmo assim (sem WhatsApp)", async () => {
    const placed = (email: string) => mailer.sent.filter((x) => x.to === email && /recebido/.test(x.subject)).at(-1);
    await updateSetting(admin, "store.whatsapp_number", "+55 11 91234-5678");
    try {
      await novoPedido("fiscal-config-no-ar@exemplo.com", false);
      expect(placed("fiscal-config-no-ar@exemplo.com")?.text).toContain("pelo WhatsApp (https://wa.me/5511912345678)");
      contactDown.on = true;
      const email = "fiscal-config-fora@exemplo.com";
      const o = await novoPedido(email, false);
      const m = placed(email);
      expect(m?.text).toContain("Nota fiscal: emitimos quando você solicitar.");
      expect(m?.text).toContain("/institucional/contato");
      expect(m?.text).not.toMatch(/WhatsApp|wa\.me/);   // o número EXISTE nas configurações: só a falha de leitura o tira
      expect(await db.auditLog.count({ where: { entityId: o.orderId, action: "email.sent.order_placed" } })).toBe(1);
    } finally { contactDown.on = false; await updateSetting(admin, "store.whatsapp_number", "[CONFIGURAR_WHATSAPP]"); }
  });

  it("avisos do pedido saem no layout da marca com o WhatsApp e o e-mail de Empresa no rodapé; com as configurações fora do ar saem iguais, sem contatos", async () => {
    const last = (email: string) => mailer.sent.filter((x) => x.to === email).at(-1)!;
    await updateSetting(admin, "store.whatsapp_number", "+55 11 91234-5678");
    await updateSetting(admin, "store.email", "atendimento@exemplo.com");
    try {
      await novoPedido("marca-ok@exemplo.com", false);
      const m = last("marca-ok@exemplo.com");
      for (const s of ["#ff3355", "#1fe07a", "#2d6bff", "prefers-color-scheme: dark", "max-width:600px", "(11) 91234-5678", 'href="https://wa.me/5511912345678"', 'href="mailto:atendimento@exemplo.com"']) expect(m.html, s).toContain(s);
      expect(m.text).toContain("WhatsApp: https://wa.me/5511912345678");
      expect(m.text).toContain("E-mail: atendimento@exemplo.com");
      contactDown.on = true;
      const o = await novoPedido("marca-fora@exemplo.com", false);
      const f = last("marca-fora@exemplo.com");
      expect(f.html).toContain("#ff3355");                                                 // o layout sai igual
      expect(f.html + f.text).not.toMatch(/wa\.me|mailto:|WhatsApp:|E-mail:/);             // só os contatos somem
      expect(await db.auditLog.count({ where: { entityId: o.orderId, action: "email.sent.order_placed" } })).toBe(1);
    } finally {
      contactDown.on = false;
      await updateSetting(admin, "store.whatsapp_number", "[CONFIGURAR_WHATSAPP]"); await updateSetting(admin, "store.email", "[CONFIGURAR_EMAIL]");
    }
  });

  it("cancelamento e estorno passam pelo fluxo de pagamento e avisam o cliente", async () => {
    fake.status = "pending";
    const pendente = await novoPedido("cancelar@exemplo.com");
    const disponivel = (await getStock(pix)).available;
    await Orders.cancelOrder(atend, pendente.orderId, "cliente desistiu");
    expect((await db.order.findUniqueOrThrow({ where: { id: pendente.orderId } })).status).toBe("cancelled");
    expect((await getStock(pix)).available).toBe(disponivel + 200);
    expect(mailer.sent.some((m) => m.to === "cancelar@exemplo.com" && /cancelado/i.test(m.subject))).toBe(true);

    fake.status = "approved";
    const pago = await novoPedido("estornar@exemplo.com");
    const onHand = (await getStock(pix)).onHand;
    await expect(Orders.cancelOrder(admin, pago.orderId, "x")).rejects.toThrow(/estorno/i); // pago não se cancela
    await expect(Orders.refundOrder(estoque, pago.orderId)).rejects.toThrow(ForbiddenError);
    await expect(Orders.refundOrder(atend, pago.orderId)).rejects.toThrow(ForbiddenError); // 26A.0: atendimento não movimenta dinheiro
    await Orders.refundOrder(financeiro, pago.orderId);
    expect((await db.order.findUniqueOrThrow({ where: { id: pago.orderId } })).status).toBe("refunded");
    expect((await getStock(pix)).onHand).toBe(onHand + 200);
    expect(mailer.sent.some((m) => m.to === "estornar@exemplo.com" && /estornado/i.test(m.subject))).toBe(true);
    // pedido sem pagamento aprovado não estorna
    const semPag = await novoPedido("semestorno@exemplo.com", false);
    await expect(Orders.refundOrder(admin, semPag.orderId)).rejects.toThrow(/aprovado/i);
  });

  it("observação interna é salva e auditada, e nunca aparece para o cliente", async () => {
    const o = await novoPedido("nota@exemplo.com");
    await expect(Orders.setInternalNote(estoque, o.orderId, "x")).rejects.toThrow(ForbiddenError);
    await Orders.setInternalNote(atend, o.orderId, "cliente pediu embalagem reforçada");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).notesInternal).toContain("embalagem reforçada");
    expect(await db.auditLog.count({ where: { action: "order.note.updated", entityId: o.orderId } })).toBe(1);
    const publico = await Orders.findCustomerOrder({ orderNumber: (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).number.toString(), email: "nota@exemplo.com" });
    expect(JSON.stringify(publico)).not.toContain("embalagem reforçada");
  });

  it("meus pedidos: cliente vê os seus; consulta por número exige e-mail correto; sem dados internos", async () => {
    const o = await novoPedido("meus@exemplo.com");
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    const customerId = order.customerId;
    const lista = await Orders.listCustomerOrders(customerId);
    expect(lista.length).toBeGreaterThanOrEqual(1);
    expect(lista[0].items[0].skuSnapshot).toBe("PIX-P39-OUT");
    const json = JSON.stringify(lista);
    for (const k of ["unitCostSnapshot", "notesInternal", "idempotencyKey", "gatewayFee", "netCents", "externalId", "customerId", "channelId"]) expect(json).not.toContain(k);

    const numero = String(order.number);
    expect(await Orders.findCustomerOrder({ orderNumber: numero, email: "MEUS@exemplo.com" })).not.toBeNull(); // e-mail sem diferenciar maiúsculas
    expect(await Orders.findCustomerOrder({ orderNumber: numero, email: "outro@exemplo.com" })).toBeNull();     // não vaza pedido alheio
    expect(await Orders.findCustomerOrder({ orderNumber: "99999999", email: "meus@exemplo.com" })).toBeNull();
    await expect(Orders.findCustomerOrder({ orderNumber: "abc", email: "meus@exemplo.com" })).rejects.toThrow();
    await expect(Orders.findCustomerOrder({ orderNumber: numero, email: "nao-e-email" })).rejects.toThrow();
  });

  it("rastreio público mostra só o que a transportadora informou", async () => {
    const o = await novoPedido("rastreio@exemplo.com");
    const numero = String((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).number);
    const semEnvio = await Orders.getTracking(numero, "rastreio@exemplo.com");
    expect(semEnvio).toMatchObject({ status: "paid" });
    expect(semEnvio!.shipment).toBeNull();
    await Orders.changeOrderStatus(atend, o.orderId, "preparing");
    await Orders.registerShipment(atend, o.orderId, { provider: "correios", serviceName: "SEDEX", trackingCode: "CC111222333BR", costCents: 4200, markShipped: true });
    const comEnvio = await Orders.getTracking(numero, "rastreio@exemplo.com");
    expect(comEnvio!.shipment).toMatchObject({ provider: "correios", serviceName: "SEDEX", trackingCode: "CC111222333BR" });
    expect(JSON.stringify(comEnvio)).not.toContain("4200"); // custo real do frete é interno
    expect(await Orders.getTracking(numero, "errado@exemplo.com")).toBeNull();
  });
});
