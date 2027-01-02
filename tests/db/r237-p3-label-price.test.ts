/**
 * R-237 P3 (docs/03-funcionalidades/PRECO_DO_ENVIO_NO_PEDIDO.md): consulta do preço do envio no pedido, com transportadora FALSA e banco
 * `_test`. Quem pode, pedido que não pode, o que sai da loja, nada gravado e limite de consultas. Dados inventados.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import * as H from "./helpers/stage25";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";
import { permissions, roles } from "@config/roles";
import { MelhorEnvioProvider } from "@/integrations/shipping/melhorenvio/melhorenvio-provider";
import { quoteLabelPrice, resetLabelPriceLimit } from "@/modules/shipping/label-price.service";

const atendimento: SessionUser = { ...H.admin, roles: ["atendimento"], permissions: [...roles.atendimento] as SessionUser["permissions"] };
const semPermissao: SessionUser = { ...H.admin, roles: ["x"], permissions: permissions.filter((p) => p !== "orders.status") as SessionUser["permissions"] };
const boxes = [{ weight: "2320", height: "28", width: "15", length: "20" }];
let calls: { url: string; body: string }[] = [];
let status = 200;
const fakeFetch = (async (url: unknown, init?: RequestInit) => {
  calls.push({ url: String(url), body: String(init?.body) });
  return new Response(JSON.stringify([{ id: 2, name: "SEDEX", company: { name: "Correios" }, price: "38.90", delivery_time: 3 }, { id: 1, name: "PAC", company: { name: "Correios" }, price: "24.30", delivery_time: 7 }]), { status });
}) as typeof fetch;
const deps = { provider: () => new MelhorEnvioProvider("token-de-teste", false, fakeFetch, "contato@exemplo.test") };
let orderId = "";
const set = (data: object) => db.order.update({ where: { id: orderId }, data });
const quote = (user: SessionUser = H.admin) => quoteLabelPrice(user, orderId, boxes, deps);

beforeAll(async () => {
  await truncateAll(); await H.setupStore();
  await db.setting.upsert({ where: { key: "store.origin_zip" }, update: { value: "01001-000" }, create: { key: "store.origin_zip", value: "01001-000", type: "string", group: "store", label: "CEP de origem" } });
  const c = await H.customer("preco@exemplo.test");
  orderId = (await H.orderFor(c, "preco@exemplo.test", "paid", 2)).orderId;
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });   // o banco confere total = itens − desconto + frete
  await set({ shippingCents: 2290, totalCents: o.totalCents - o.shippingCents + 2290, shippingSelected: { provider: "melhorenvio", serviceCode: "1", displayName: "Correios PAC", priceStatus: "quoted" } });
}, 180_000);
beforeEach(() => { calls = []; status = 200; resetLabelPriceLimit(H.admin.id); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("consulta do preço do envio", () => {
  it("Administrador e Atendimento: preço, diferença e o serviço que o cliente escolheu", async () => {
    for (const user of [H.admin, atendimento]) {
      const r = await quote(user);
      expect(r).toMatchObject({ ok: true, chosenMissing: false, options: [{ serviceCode: "1", priceCents: 2430, chosen: true, compared: { tone: "worse" } }, { serviceCode: "2", priceCents: 3890, chosen: false }] });
    }
  });
  it("para o Melhor Envio vão só CEPs, medidas, peso e o valor dos itens; nada é gravado", async () => {
    const snapshot = async () => ({ order: await db.order.findUnique({ where: { id: orderId } }), audit: await db.auditLog.count(), ship: await db.shipment.count(), settings: await db.setting.count() });
    const before = await snapshot();
    await quote();
    expect(await snapshot()).toEqual(before);
    const sent = JSON.parse(calls[0]!.body) as { from: object; to: object; products: { insurance_value: number; quantity: number }[] };
    expect(Object.keys(sent).sort()).toEqual(["from", "products", "to"]);
    expect(sent.from).toEqual({ postal_code: "01001000" });
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    expect(sent.to).toEqual({ postal_code: (order.shippingAddress as { zip: string }).zip.replace(/\D/g, "") });
    expect(sent.products).toEqual([{ id: "0", width: 15, height: 28, length: 20, weight: 2.32, insurance_value: order.items.reduce((s, i) => s + i.totalCents, 0) / 100, quantity: 1 }]);
    const snap = order.customerSnapshot as { name: string; email: string; phone: string };
    for (const v of [snap.name, snap.email, snap.phone, (order.shippingAddress as { street: string }).street]) expect(calls[0]!.body).not.toContain(v);
  });
  it("sem permissão, pedido que não existe e id malformado: recusa sem chamar ninguém", async () => {
    await expect(quote(semPermissao)).rejects.toThrow(ForbiddenError);
    await expect(quoteLabelPrice(H.admin, "00000000-0000-4000-8000-00000000dead", boxes, deps)).rejects.toThrow(NotFoundError);
    await expect(quoteLabelPrice(H.admin, "x' or 1=1", boxes, deps)).rejects.toThrow(NotFoundError);
    expect(calls).toHaveLength(0);
  });
  it("pedido não pago, cancelado, entregue, retirada ou com cancelamento em andamento: não consulta", async () => {
    const blocked = async (label: string) => { expect(await quote(), label).toMatchObject({ ok: false, message: expect.stringContaining("não aceita mais") }); };
    for (const s of ["awaiting_payment", "cancelled", "delivered", "refunded"] as const) { await set({ status: s }); await blocked(s); }
    await set({ status: "paid", shippingSelected: { provider: "pickup", serviceCode: "store", displayName: "Retirar na loja" } }); await blocked("retirada");
    await set({ shippingSelected: { provider: "melhorenvio", serviceCode: "1", displayName: "Correios PAC" } });
    const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    const req = await db.afterSalesRequest.create({ data: { orderId, customerId: o.customerId!, type: "cancel", status: "open", reason: "changed_mind" } });
    await blocked("cancelamento em andamento");
    await db.afterSalesRequest.delete({ where: { id: req.id } });
    expect(calls).toHaveLength(0);
  });
  it("caixa inválida e CEP de origem ausente: diz o motivo sem chamar", async () => {
    expect(await quoteLabelPrice(H.admin, orderId, [{ weight: "", height: "1", width: "1", length: "1" }], deps)).toMatchObject({ ok: false, message: expect.stringContaining("Preencha") });
    await db.setting.update({ where: { key: "store.origin_zip" }, data: { value: "" } });
    try { expect(await quote()).toMatchObject({ ok: false, message: expect.stringContaining("CEP de origem") }); }
    finally { await db.setting.update({ where: { key: "store.origin_zip" }, data: { value: "01001-000" } }); }
    expect(calls).toHaveLength(0);
  });
  it("Melhor Envio fora ou chave recusada: a frase certa, nunca a tabela própria", async () => {
    status = 503;
    expect(await quote()).toEqual({ ok: false, message: "O Melhor Envio não respondeu. Nada foi comprado. Tente de novo." });
    status = 401;
    expect(await quote()).toEqual({ ok: false, message: "O preço real não está disponível: o Melhor Envio não está conectado. Peça ao suporte técnico." });
  });
  it("o serviço escolhido que não veio é avisado", async () => {
    await set({ shippingSelected: { provider: "melhorenvio", serviceCode: "99", displayName: "Outra" } });
    expect(await quote()).toMatchObject({ ok: true, chosenMissing: true });
  });
  it("limite de 20 consultas por pessoa a cada 10 minutos", async () => {
    for (let i = 0; i < 20; i++) await quote();
    expect(await quote()).toMatchObject({ ok: false, message: expect.stringContaining("Muitas consultas") });
    expect(calls).toHaveLength(20);
  });
});

describe("M1 da r314: parte do frete paga pela loja", () => {
  it("cliente + loja = preço da etiqueta: o previsto aparece separado do que passa dele", async () => {
    const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    await set({ status: "paid", shippingCents: 930, totalCents: o.totalCents - o.shippingCents + 930,
      shippingSelected: { provider: "melhorenvio", serviceCode: "1", displayName: "Correios PAC", priceStatus: "quoted", storeSubsidyCents: 1500 } });
    const r = await quote();
    if (!r.ok) throw new Error(r.message);
    expect(r.paidSentence.replace(/\s/g, " ")).toBe("O cliente pagou R$ 9,30 de frete e escolheu Correios PAC. A loja já ia pagar R$ 15,00 desse frete.");
    expect(r.options.map((x) => x.compared?.text.replace(/\s/g, " "))).toEqual(["a loja paga R$ 15,00, como previsto", "R$ 14,60 além do previsto"]);
  });
});
