/**
 * Retirada expressa, partes D e E (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §2.2, §4.4): vitrine atrás da chave e configuração no painel. Escrito ANTES do código. Banco `_test`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import { env } from "@config/env";
import * as Ship from "@/modules/shipping/shipping.service";
import { pickupExpressPublic, pickupOfferBadge, setPickupExpressConfig, pickupExpressSettings } from "@/modules/pickup-express";
import * as Cart from "@/modules/cart/cart.service";
import * as Pay from "@/modules/payments/payments.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { runReadiness } from "@/modules/ops/readiness";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { SessionUser } from "@/modules/auth/rbac";

vi.mock("@/integrations/shipping/melhorenvio/melhorenvio-provider", () => ({ MelhorEnvioProvider: class { id = "melhorenvio"; isConfigured() { return false; } async quote() { return []; } } }));

const SP = "04567-000"; const RJ = "20040-000"; const EXPRESS = "pickup_express";
const ADDRESS = "Rua da Loja, 100 - São Paulo/SP";
const setSetting = (key: string, value: unknown) => db.setting.upsert({ where: { key }, create: { key, value: value as never, type: typeof value === "boolean" ? "boolean" : "string", group: "loja", label: key }, update: { value: value as never } });
const quoteIds = async (zip: string, qty = 1) => (await Ship.quoteOfferShipping(zip, ctx.off100, qty)).options.map((o) => o.providerId);
const slug = async () => (await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { slug: true } })).slug;
const todaySp = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

beforeAll(async () => {
  await truncateAll(); await setupStore(); await setSetting("store.pickup_address", ADDRESS);
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  await db.user.upsert({ where: { id: admin.id }, create: { id: admin.id, email: admin.email, name: admin.name, passwordHash: "x" }, update: {} });
}, 180_000);
beforeEach(async () => { Ship.clearShippingCache(); env.PICKUP_CODE_SECRET = "s".repeat(32); await setSetting("pickup.express.enabled", true); await db.setting.deleteMany({ where: { key: { in: ["pickup.express.closed_dates", "pickup.express.arrival_note", "pickup.express.region"] } } }); });
afterAll(async () => { env.PICKUP_CODE_SECRET = undefined; setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("vitrine atrás da chave (§2.2)", () => {
  it("chave desligada: nada na vitrine e nada na estimativa do produto", async () => {
    await setSetting("pickup.express.enabled", false);
    expect(await pickupExpressPublic()).toBe(false);
    expect(await pickupOfferBadge(await slug())).toEqual({ offerIds: [], label: null });
    expect(await quoteIds(SP)).not.toContain(EXPRESS);
  });
  it("sem endereço configurado: também nada", async () => {
    await setSetting("store.pickup_address", "[CONFIGURAR_RETIRADA]");
    try { expect(await pickupExpressPublic()).toBe(false); } finally { await setSetting("store.pickup_address", ADDRESS); }
  });
  it("ligada: linha na estimativa só em SP capital, sem o endereço", async () => {
    expect(await pickupExpressPublic()).toBe(true);
    expect(await quoteIds(SP)).toContain(EXPRESS);
    expect(await quoteIds(RJ)).not.toContain(EXPRESS);
    const o = (await Ship.quoteOfferShipping(SP, ctx.off100, 1)).options.find((x) => x.providerId === EXPRESS);
    expect(JSON.stringify(o)).not.toContain("Rua da Loja");
  });
  it("selo só nas opções em estoque que cabem em moto; sem peso cadastrado, sem selo", async () => {
    const b = await pickupOfferBadge(await slug());
    expect(b.offerIds).toContain(ctx.off100); expect(b.label).toMatch(/Retirada expressa em SP/);
    const before = await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { weightGrams: true } });
    await db.product.update({ where: { id: ctx.productId }, data: { weightGrams: 60_000 } });
    try { expect((await pickupOfferBadge(await slug())).offerIds).toEqual([]); expect(await quoteIds(SP)).not.toContain(EXPRESS); }
    finally { await db.product.update({ where: { id: ctx.productId }, data: before }); }
    await db.product.update({ where: { id: ctx.productId }, data: { weightGrams: null } });
    try { expect((await pickupOfferBadge(await slug())).offerIds).toEqual([]); }
    finally { await db.product.update({ where: { id: ctx.productId }, data: before }); }
  });
  it("produto que não existe: sem selo", async () => {
    expect(await pickupOfferBadge(`nao-existe-${randomUUID().slice(0, 6)}`)).toEqual({ offerIds: [], label: null });
  });
});

describe("região antes de pagar (decisão 16 do dono)", () => {
  const option = async () => (await Ship.quoteOfferShipping(SP, ctx.off100, 1)).options.find((x) => x.providerId === EXPRESS);
  it("padrão Jabaquara na opção e no selo; o endereço completo continua de fora", async () => {
    await db.setting.deleteMany({ where: { key: "pickup.express.region" } });
    const o = await option();
    expect(o?.note).toContain("Retirada na região do Jabaquara, São Paulo/SP");
    expect(JSON.stringify(o)).not.toContain("Rua da Loja");
    expect((await pickupOfferBadge(await slug())).label).toContain("Jabaquara");
  });
  it("vale também fora do horário e num dia fechado", async () => {
    await setPickupExpressConfig(admin, { enabled: true, arrivalNote: "", closedDates: todaySp() });
    expect((await option())?.note).toContain("Retirada na região do Jabaquara, São Paulo/SP");
  });
  it("fonte única: mudar no painel muda em todo lugar; quem escreve o artigo decide", async () => {
    await setPickupExpressConfig(admin, { enabled: true, arrivalNote: "", closedDates: "", region: "da Vila Mariana" });
    expect((await option())?.note).toContain("Retirada na região da Vila Mariana, São Paulo/SP");
    expect((await pickupOfferBadge(await slug())).label).toContain("Vila Mariana");
    expect(await pickupExpressSettings(admin)).toMatchObject({ region: "da Vila Mariana" });
    await setPickupExpressConfig(admin, { enabled: true, arrivalNote: "", closedDates: "", region: "Jabaquara" });
  });
  it.each(["", "x", "veja https://golpe.example", "y".repeat(61)])("região inválida %j: recusa", async (bad) => {
    await expect(setPickupExpressConfig(admin, { enabled: true, arrivalNote: "", closedDates: "", region: bad })).rejects.toThrow();
  });
});

describe("revisão do #214", () => {
  it("M-3: só a expressa na lista: o motivo das outras entregas não some", async () => {
    const origin = await db.setting.findUniqueOrThrow({ where: { key: "store.origin_zip" } });
    await setSetting("store.origin_zip", "[CONFIGURAR_CEP_ORIGEM]");
    try {
      const r = await Ship.quoteOfferShipping(SP, ctx.off100, 1);
      expect(r.options.map((o) => o.providerId)).toEqual([EXPRESS]);
      expect(r.unavailableReason).toMatch(/CEP de origem/);
    } finally { await setSetting("store.origin_zip", origin.value); Ship.clearShippingCache(); }
  });
  it("M-3: com outras opções na lista, nenhum motivo aparece", async () => {
    expect((await Ship.quoteOfferShipping(SP, ctx.off100, 1)).unavailableReason).toBeNull();
  });
  it("M-1: a prontidão avisa quando há retirada pendente; sem segredo com pendência, bloqueia mesmo com a chave desligada", async () => {
    const check = async () => (await runReadiness()).checks.find((c) => c.id === "PICKUP_EXPRESS");
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 2);
    const r = await placeOrder(t, null, { name: "Cliente RE", email: `re.${randomUUID().slice(0, 8)}@exemplo.com`, phone: "11999990000", address: { zip: SP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "pickup_express:express", pickupTermsAccepted: true });
    expect((await pickupExpressSettings(admin)).pending).toBe(0);
    const p = await db.payment.create({ data: { orderId: r.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: r.totalCents } });
    await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
    expect((await pickupExpressSettings(admin)).pending).toBe(1);
    expect(await check()).toMatchObject({ status: "READY", detail: expect.stringMatching(/1 retirada.*não troque o PICKUP_CODE_SECRET/) });
    await setSetting("pickup.express.enabled", false);
    env.PICKUP_CODE_SECRET = undefined;
    expect(await check()).toMatchObject({ status: "BLOCKED", detail: expect.stringMatching(/1 retirada/) });
    env.PICKUP_CODE_SECRET = "s".repeat(32);
    await db.order.update({ where: { id: r.orderId }, data: { status: "cancelled", cancelledAt: new Date() } });
    expect((await pickupExpressSettings(admin)).pending).toBe(0);
  });
});

describe("configuração no painel (§4.4)", () => {
  it("salva a chave, as instruções e os feriados, com auditoria; a loja obedece na hora", async () => {
    await setPickupExpressConfig(admin, { enabled: false, arrivalNote: "Toque a campainha e aguarde na calçada.", closedDates: "2026-12-25\n2027-01-01" });
    expect(await pickupExpressSettings(admin)).toMatchObject({ enabled: false, arrivalNote: "Toque a campainha e aguarde na calçada.", closedDates: ["2026-12-25", "2027-01-01"], secretOk: true, addressOk: true });
    expect(await pickupExpressPublic()).toBe(false);
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: "pickup.express.enabled" } })).toBeGreaterThan(0);
    await setPickupExpressConfig(admin, { enabled: true, arrivalNote: "", closedDates: "" });
    expect(await pickupExpressPublic()).toBe(true);
  });
  it("feriado de hoje: a opção continua, avisando que está fechada (nunca promete 60 min)", async () => {
    await setPickupExpressConfig(admin, { enabled: true, arrivalNote: "", closedDates: todaySp() });
    const o = (await Ship.quoteOfferShipping(SP, ctx.off100, 1)).options.find((x) => x.providerId === EXPRESS);
    expect(o?.pickupClosed).toBe(true);
    expect(o?.note).toMatch(/Loja fechada agora/);
  });
  it.each(["31/12/2026", "2026-13-01", "2026-02-30", "feriado"])("data inválida %s: recusa e nada muda", async (bad) => {
    await expect(setPickupExpressConfig(admin, { enabled: false, arrivalNote: "", closedDates: bad })).rejects.toThrow(/AAAA-MM-DD/);
    expect(await pickupExpressPublic()).toBe(true);
  });
  it("instruções longas demais ou com endereço de site: recusa", async () => {
    await expect(setPickupExpressConfig(admin, { enabled: true, arrivalNote: "x".repeat(301), closedDates: "" })).rejects.toThrow();
    await expect(setPickupExpressConfig(admin, { enabled: true, arrivalNote: "veja https://golpe.example", closedDates: "" })).rejects.toThrow(/site/);
  });
  it("sem a permissão settings.write: recusa", async () => {
    const viewer = { ...admin, id: randomUUID(), permissions: ["orders.read"] } as SessionUser;
    await expect(setPickupExpressConfig(viewer, { enabled: false, arrivalNote: "", closedDates: "" })).rejects.toThrow();
    expect(await pickupExpressPublic()).toBe(true);
  });
});
