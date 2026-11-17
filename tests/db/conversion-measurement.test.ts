/**
 * Medição das vendas dos anúncios do Google (R-220 — docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md) — banco `_test`, serviços reais.
 * Escrito ANTES do código. Prova, do lado do servidor:
 *  - desligado por padrão e sem ID (ou sem rótulo) = nada;
 *  - o painel grava só com permissão, formato válido e auditoria; esvaziar desliga;
 *  - o evento de compra só existe com consentimento E pedido PAGO (nunca aguardando, cancelado, estornado, de outro canal, antigo);
 *  - o `transaction_id` é estável, embaralhado (não é id nem número do pedido) e o valor é produtos − desconto (sem frete);
 *  - nenhum dado pessoal no que vai ao navegador.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ValidationError } from "@/lib/errors";
import { getAdsTrackingConfig, getAdsTrackingSettings, purchaseConversionFor, setAdsTrackingConfig, transactionIdFor } from "@/modules/conversion-measurement";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000004a1", email: "ads@x", name: "Admin Ads", roles: ["admin"], permissions: [...roles.admin] };
const semPermissao: SessionUser = { ...admin, roles: ["custom"], permissions: ["orders.read"] };
const ID = "AW-123456789";
const LABEL = "AbCdEfGh12";
const NOW = new Date("2026-11-20T15:00:00Z");
const horas = (h: number) => new Date(NOW.getTime() - h * 3600_000);

let siteId = "", mlId = "", customerId = "";
async function pedido(o: { status?: "awaiting_payment" | "paid" | "preparing" | "shipped" | "delivered" | "cancelled" | "refunded"; paidAt?: Date | null; subtotal?: number; discount?: number; shipping?: number; channel?: string }) {
  const subtotal = o.subtotal ?? 10_000, discount = o.discount ?? 0, shipping = o.shipping ?? 2_500;
  return db.order.create({ data: { channelId: o.channel ?? siteId, customerId, status: o.status ?? "paid", paidAt: o.paidAt === undefined ? horas(1) : o.paidAt,
    subtotalCents: subtotal, discountCents: discount, shippingCents: shipping, totalCents: subtotal - discount + shipping,
    customerSnapshot: { name: "Maria da Silva", email: "maria@exemplo.com", phone: "11999990000", cpf: "12345678909" }, shippingAddress: { street: "Rua Teste", number: "10", city: "São Paulo", state: "SP" } } });
}
const ligar = () => setAdsTrackingConfig(admin, { conversionId: ID, purchaseLabel: LABEL });

beforeAll(async () => {
  await truncateAll();
  siteId = (await db.salesChannel.create({ data: { code: "site", name: "Loja própria" } })).id;
  mlId = (await db.salesChannel.create({ data: { code: "mercado_livre", name: "Mercado Livre" } })).id;
  customerId = (await db.customer.create({ data: { email: "maria@exemplo.com", name: "Maria da Silva" } })).id;
});
beforeEach(async () => { await db.setting.deleteMany({ where: { key: { startsWith: "ads." } } }); await db.auditLog.deleteMany({}); });
afterAll(async () => { await db.$disconnect(); });

describe("configuração do painel", () => {
  it("desligada por padrão: sem ID, sem rótulo, nada", async () => {
    expect(await getAdsTrackingConfig()).toBeNull();
    expect(await purchaseConversionFor((await pedido({})).id, "granted", NOW)).toBeNull();
  });
  it("grava com permissão, formato válido e auditoria; a 1ª gravação cria a linha (sem migration)", async () => {
    const r = await ligar();
    expect(r.enabled).toBe(true);
    expect(await getAdsTrackingConfig()).toEqual({ conversionId: ID, purchaseLabel: LABEL });
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: "ads.google_conversion_id" } })).toBe(1);
    expect(await getAdsTrackingSettings(admin)).toEqual({ conversionId: ID, purchaseLabel: LABEL, enabled: true });
  });
  it("sem a permissão: recusa e não grava", async () => {
    await expect(setAdsTrackingConfig(semPermissao, { conversionId: ID, purchaseLabel: LABEL })).rejects.toThrow();
    await expect(getAdsTrackingSettings(semPermissao)).rejects.toThrow();
    expect(await db.setting.count({ where: { key: { startsWith: "ads." } } })).toBe(0);
  });
  it("só integrations.write (sem settings.write): recusa ANTES de gravar qualquer coisa (revisão do #233, B-2)", async () => {
    const soIntegracoes: SessionUser = { ...admin, roles: ["custom"], permissions: ["integrations.write"] };
    await expect(setAdsTrackingConfig(soIntegracoes, { conversionId: ID, purchaseLabel: LABEL })).rejects.toThrow();
    expect(await db.setting.count({ where: { key: { startsWith: "ads." } } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "setting.updated" } })).toBe(0);
    const comAmbas: SessionUser = { ...admin, roles: ["custom"], permissions: ["integrations.write", "settings.write"] };
    expect((await setAdsTrackingConfig(comAmbas, { conversionId: ID, purchaseLabel: LABEL })).enabled).toBe(true);
  });
  it("formato inválido ou só um dos dois campos: recusa e não muda o que já estava", async () => {
    await ligar();
    for (const bad of [{ conversionId: "AW-1", purchaseLabel: LABEL }, { conversionId: ID, purchaseLabel: "a b" }, { conversionId: ID, purchaseLabel: "" }, { conversionId: "", purchaseLabel: LABEL },
      { conversionId: "AW-123456789\"><script>alert(1)</script>", purchaseLabel: LABEL }, { conversionId: ID, purchaseLabel: "x/../y" }]) {
      await expect(setAdsTrackingConfig(admin, bad), JSON.stringify(bad)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await getAdsTrackingConfig()).toEqual({ conversionId: ID, purchaseLabel: LABEL });
  });
  it("esvaziar os dois campos DESLIGA (rollback sem deploy)", async () => {
    await ligar();
    const r = await setAdsTrackingConfig(admin, { conversionId: "", purchaseLabel: "" });
    expect(r.enabled).toBe(false);
    expect(await getAdsTrackingConfig()).toBeNull();
  });
  it("valor ruim que já estivesse no banco (edição direta) = desligado; nunca vira script", async () => {
    await db.setting.createMany({ data: [
      { key: "ads.google_conversion_id", value: "AW-1\"><script>", type: "string", group: "ads", label: "x" },
      { key: "ads.google_purchase_label", value: LABEL, type: "string", group: "ads", label: "y" }] });
    expect(await getAdsTrackingConfig()).toBeNull();
  });
});

describe("evento de compra: só com consentimento e pagamento aprovado", () => {
  beforeEach(async () => { await ligar(); });

  it("pedido pago + consentimento: devolve valor (produtos − desconto, sem frete), BRL e transaction_id", async () => {
    const o = await pedido({ subtotal: 20_000, discount: 2_000, shipping: 3_000 });
    const e = await purchaseConversionFor(o.id, "granted", NOW);
    expect(e).toEqual({ conversionId: ID, label: LABEL, value: 180, currency: "BRL", transactionId: transactionIdFor(o.id) });
  });
  it("sem consentimento: nada", async () => {
    const o = await pedido({});
    expect(await purchaseConversionFor(o.id, "denied", NOW)).toBeNull();
  });
  it("transaction_id: estável, 32 hex, diferente por pedido e SEM o id nem o número do pedido", async () => {
    const a = await pedido({}), b = await pedido({});
    const ta = transactionIdFor(a.id);
    expect(ta).toMatch(/^[0-9a-f]{32}$/);
    expect(transactionIdFor(a.id)).toBe(ta);
    expect(transactionIdFor(b.id)).not.toBe(ta);
    expect(ta).not.toContain(a.id.replace(/-/g, "").slice(0, 12));
    expect(ta).not.toBe(String(a.number));
    const e = (await purchaseConversionFor(a.id, "granted", NOW))!;
    expect(JSON.stringify(e)).not.toContain(a.id);
  });
  it("status que contam como pago: paid, preparing, shipped, delivered", async () => {
    for (const status of ["paid", "preparing", "shipped", "delivered"] as const) {
      const o = await pedido({ status });
      expect(await purchaseConversionFor(o.id, "granted", NOW), status).not.toBeNull();
    }
  });
  it("aguardando pagamento (inclusive cobrança pendente ou desconhecida), cancelado e estornado: NADA", async () => {
    for (const status of ["awaiting_payment", "cancelled", "refunded"] as const) {
      const o = await pedido({ status, paidAt: status === "awaiting_payment" ? null : horas(1) });
      expect(await purchaseConversionFor(o.id, "granted", NOW), status).toBeNull();
    }
  });
  it("status pago mas SEM data de pagamento (dado inconsistente): nada — sem prova, sem evento", async () => {
    const o = await pedido({ status: "paid", paidAt: null });
    expect(await purchaseConversionFor(o.id, "granted", NOW)).toBeNull();
  });
  it("pago há mais de 7 dias: nada (a página do pedido não vira uma 2ª contagem)", async () => {
    expect(await purchaseConversionFor((await pedido({ paidAt: horas(24 * 6) })).id, "granted", NOW)).not.toBeNull();
    expect(await purchaseConversionFor((await pedido({ paidAt: horas(24 * 8) })).id, "granted", NOW)).toBeNull();
  });
  it("pedido de outro canal (Mercado Livre): nada", async () => {
    expect(await purchaseConversionFor((await pedido({ channel: mlId })).id, "granted", NOW)).toBeNull();
  });
  it("valor zero (cupom de 100%): nada", async () => {
    expect(await purchaseConversionFor((await pedido({ subtotal: 5_000, discount: 5_000, shipping: 0 })).id, "granted", NOW)).toBeNull();
  });
  it("id inexistente ou mal formado: nada (e não quebra)", async () => {
    expect(await purchaseConversionFor("00000000-0000-4000-8000-00000000dead", "granted", NOW)).toBeNull();
    expect(await purchaseConversionFor("não-é-uuid", "granted", NOW)).toBeNull();
  });
  it("NENHUM dado pessoal no que vai ao navegador", async () => {
    const o = await pedido({});
    const json = JSON.stringify(await purchaseConversionFor(o.id, "granted", NOW));
    for (const dado of ["Maria", "maria@exemplo.com", "11999990000", "12345678909", "Rua Teste", "São Paulo", o.id])
      expect(json, dado).not.toContain(dado);
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(["conversionId", "currency", "label", "transactionId", "value"]);
    expect(Object.values(JSON.parse(json)).map(String), "número do pedido").not.toContain(String(o.number));
  });
  it("só LEITURA: ler o evento não muda o pedido", async () => {
    const o = await pedido({});
    const antes = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    await purchaseConversionFor(o.id, "granted", NOW); await purchaseConversionFor(o.id, "granted", NOW);
    expect(await db.order.findUniqueOrThrow({ where: { id: o.id } })).toEqual(antes);
  });
  it("desligar no painel corta o evento na hora", async () => {
    const o = await pedido({});
    expect(await purchaseConversionFor(o.id, "granted", NOW)).not.toBeNull();
    await setAdsTrackingConfig(admin, { conversionId: "", purchaseLabel: "" });
    expect(await purchaseConversionFor(o.id, "granted", NOW)).toBeNull();
  });
});
