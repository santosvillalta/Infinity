import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import * as Cart from "@/modules/cart/cart.service";
import * as Ship from "@/modules/shipping/shipping.service";
import { MelhorEnvioProvider } from "@/integrations/shipping/melhorenvio/melhorenvio-provider";
import { InternalTableProvider } from "@/integrations/shipping/internal-table/internal-table-provider";
import { PickupProvider } from "@/integrations/shipping/pickup/pickup-provider";
import { placeOrder, getCheckoutSummary } from "@/modules/checkout/checkout.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000007", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const T = () => Cart.newCartToken();
const DADOS = { name: "Cliente Frete", email: "frete@exemplo.com", phone: "11999997777",
  address: { zip: "04567-000", street: "Rua A", number: "10", district: "Centro", city: "São Paulo", state: "SP" } };
let pix = ""; let off100 = ""; let semMedidas = ""; let offSemMedidas = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 100_000 });
  await setProductStatus(admin, pix, "active");
  // produto ativo por orçamento, sem medidas (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md A2)
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } });
  semMedidas = p.id; offSemMedidas = (await db.productOffer.findFirstOrThrow({ where: { productId: p.id } })).id;
});
afterEachCleanup();
function afterEachCleanup() { beforeEach(() => { Ship.clearShippingCache(); }); }
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 13 — frete", () => {
  it("CEP de origem pendente (A1): nada é inventado, cotação indisponível com motivo", async () => {
    expect(await Ship.getOriginZip()).toBeNull(); // settings ainda tem [CONFIGURAR_CEP_ORIGEM]
    const r = await Ship.quoteShipping("04567-000", [{ weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }], 4975);
    expect(r.options).toEqual([]);
    expect(r.unavailableReason).toMatch(/origem/i);
  });

  it("CEP inválido é rejeitado; CEP com máscara é aceito", async () => {
    await updateSetting(admin, "store.origin_zip", "01001-000");
    expect(await Ship.getOriginZip()).toBe("01001000");
    await expect(Ship.quoteShipping("123", [], 0)).rejects.toThrow(/8 dígitos/);
    await expect(Ship.quoteShipping("abcdefgh", [], 0)).rejects.toThrow();
  });

  it("produto sem peso/dimensões (A2) não entra na cotação e é listado ao administrador", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const ok = await Ship.packagesForCart(t);
    expect(ok.packages).toHaveLength(1);
    expect(ok.packages[0]).toMatchObject({ weightGrams: 200 * 100, quantity: 1 }); // medidas da unidade base × pack
    expect(ok.missingDimensions).toEqual([]);
    await setChannelPrice(admin, { channelCode: "site", offerId: offSemMedidas, regularPriceCents: 35000 });
    await addImage(admin, semMedidas, { url: "/x.jpg" });
    await db.product.update({ where: { id: semMedidas }, data: { needsReview: false, status: "active", saleMode: "quote" } });
    const t2 = T(); await Cart.addItem(t2, null, offSemMedidas, 1).catch(() => undefined);
    const r = await Ship.packagesForCart(t2);
    expect(r.packages).toEqual([]);
    expect(await Ship.quoteShipping("04567-000", r.packages, 0)).toMatchObject({ options: [], unavailableReason: expect.stringMatching(/peso|medidas/i) });
  });

  it("tabela interna: sem faixas não inventa preço; com faixas cotiza; o frete grátis (R-190) vem da política da loja, não da tabela", async () => {
    const provider = new InternalTableProvider();
    expect(await provider.isConfigured()).toBe(false);
    const pkgs = [{ weightGrams: 2000, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }];
    expect(await provider.quote({ originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 4975 })).toEqual([]);
    await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio padrão", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 100000, priceCents: 2500, etaDays: 3 }], freeAboveCents: 50000 } } });
    expect(await provider.isConfigured()).toBe(true);
    const [opt] = await provider.quote({ originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 4975 });
    expect(opt).toMatchObject({ providerId: "internal_table", priceCents: 2500, etaDays: 3, estimated: true });
    const [raw] = await provider.quote({ originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 60000 });
    expect(raw).toMatchObject({ priceCents: 2500, priceStatus: "quoted" });            // a tabela só dá o preço da faixa
    const viaLoja = await Ship.quoteShipping("04567-000", pkgs, 60000);                 // a cotação da loja aplica o frete grátis com teto
    expect(viaLoja.options.find((o) => o.providerId === "internal_table")).toMatchObject({ priceCents: 0, priceStatus: "free", storeSubsidyCents: 2500 });
    // faixa de CEP e peso fora da tabela → sem opção (não extrapola)
    expect(await provider.quote({ originZip: "01001000", destinationZip: "90000000", packages: pkgs, subtotalCents: 4975 })).toEqual([]);
    expect(await provider.quote({ originZip: "01001000", destinationZip: "04567000", packages: [{ ...pkgs[0], weightGrams: 999999 }], subtotalCents: 4975 })).toEqual([]);
  });

  it("Melhor Envio: sem credenciais não é consultado; erro, timeout e resposta inválida caem no fallback", async () => {
    expect(new MelhorEnvioProvider(undefined).isConfigured()).toBe(false);
    const pkgs = [{ weightGrams: 2000, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }];
    const input = { originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 4975 };
    const ok = new MelhorEnvioProvider("token", true, (async () => new Response(JSON.stringify([
      { id: 1, name: "PAC", company: { name: "Correios" }, price: "24.50", delivery_time: 5 },
      { id: 2, name: "SEDEX", company: { name: "Correios" }, price: "38.90", delivery_time: 2 },
      { id: 3, name: "Indisponível", error: "CEP não atendido" },
    ]), { status: 200 })) as unknown as typeof fetch);
    const options = await ok.quote(input);
    expect(options).toHaveLength(2);                                   // serviço com erro é descartado
    expect(options[0]).toMatchObject({ displayName: "Correios PAC", priceCents: 2450, etaDays: 5, estimated: false });
    const erro = new MelhorEnvioProvider("token", true, (async () => new Response("erro", { status: 500 })) as unknown as typeof fetch);
    expect(await erro.quote(input)).toEqual([]);
    const timeout = new MelhorEnvioProvider("token", true, (() => new Promise((_, rej) => setTimeout(() => rej(new Error("aborted")), 5))) as unknown as typeof fetch);
    expect(await timeout.quote(input)).toEqual([]);
    const lixo = new MelhorEnvioProvider("token", true, (async () => new Response(JSON.stringify({ message: "unauthorized" }), { status: 200 })) as unknown as typeof fetch);
    expect(await lixo.quote(input)).toEqual([]);
  });

  it("Melhor Envio: User-Agent com o nome da loja E o e-mail de contato técnico (exigido pela documentação oficial)", async () => {
    const pkgs = [{ weightGrams: 2000, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }];
    const input = { originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 4975 };
    const headers: Record<string, string>[] = []; const urls: string[] = [];
    const f = (async (url: string, init: RequestInit) => { urls.push(url); headers.push(init.headers as Record<string, string>); return new Response("[]", { status: 200 }); }) as unknown as typeof fetch;
    try {
      // e-mail de contato da loja (Painel → Empresa) é o preferido
      await updateSetting(admin, "store.email", "contato@loja-teste.exemplo");
      await new MelhorEnvioProvider("token", false, f).quote(input);
      expect(headers.at(-1)!["User-Agent"]).toBe("Infinity Technology (contato@loja-teste.exemplo)");
      expect(urls.at(-1)).toBe("https://melhorenvio.com.br/api/v2/me/shipment/calculate");
      // sem e-mail válido da loja: o remetente do e-mail transacional (EMAIL_FROM), nunca um valor inventado
      await updateSetting(admin, "store.email", "não é e-mail\r\nX-Injetado: 1");
      await new MelhorEnvioProvider("token", true, f, "Infinity Technology <no-reply@loja-teste.exemplo>").quote(input);
      expect(headers.at(-1)!["User-Agent"]).toBe("Infinity Technology (no-reply@loja-teste.exemplo)");
      expect(urls.at(-1)).toBe("https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate");
      // nenhum e-mail válido (loja sem e-mail e EMAIL_FROM do padrão local, sem TLD): só o nome
      await updateSetting(admin, "store.email", "[CONFIGURAR_EMAIL]");
      await new MelhorEnvioProvider("token", true, f, "Infinity Technology <no-reply@localhost>").quote(input);
      expect(headers.at(-1)!["User-Agent"]).toBe("Infinity Technology");
      for (const h of headers) expect(h["User-Agent"]).not.toMatch(/[\r\n]/);
    } finally {
      await updateSetting(admin, "store.email", "[CONFIGURAR_EMAIL]");
    }
  });

  it("Melhor Envio: em produção, sandbox é RECUSADO (não chama a API nem conta como configurado); produção real segue", async () => {
    const pkgs = [{ weightGrams: 2000, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }];
    const input = { originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 4975 };
    const urls: string[] = [];
    const f = (async (url: string) => { urls.push(url);
      return new Response(JSON.stringify([{ id: 1, name: "PAC", company: { name: "Correios" }, price: "10.00", delivery_time: 3 }]), { status: 200 }); }) as unknown as typeof fetch;
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("APP_ENV", "");
    try {
      // token de sandbox colado por engano no servidor: o preço do sandbox nunca chega ao cliente real
      const sandbox = new MelhorEnvioProvider("token", true, f);
      expect(sandbox.isConfigured()).toBe(false);
      expect(await sandbox.quote(input)).toEqual([]);
      expect(urls).toEqual([]);
      const real = new MelhorEnvioProvider("token", false, f);
      expect(real.isConfigured()).toBe(true);
      expect(await real.quote(input)).toHaveLength(1);
      expect(urls).toEqual(["https://melhorenvio.com.br/api/v2/me/shipment/calculate"]);
    } finally { vi.unstubAllEnvs(); }
  });

  it("Melhor Envio: e-mail acima de 254 caracteres não vai no User-Agent", async () => {
    const headers: Record<string, string>[] = [];
    const f = (async (_u: string, init: RequestInit) => { headers.push(init.headers as Record<string, string>); return new Response("[]", { status: 200 }); }) as unknown as typeof fetch;
    const pkgs = [{ weightGrams: 2000, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }];
    const longo = `a@${"b".repeat(250)}.com`;
    await new MelhorEnvioProvider("token", false, f, longo).quote({ originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 4975 });
    expect(headers[0]["User-Agent"]).toBe("Infinity Technology");
  });

  it("Melhor Envio: banco fora ao ler o e-mail de contato ⇒ a cotação segue, com o User-Agent só com o nome", async () => {
    const Settings = await import("@/modules/settings/settings.service");
    const spy = vi.spyOn(Settings, "getSetting").mockRejectedValueOnce(new Error("banco fora"));
    try {
      const headers: Record<string, string>[] = [];
      const f = (async (_u: string, init: RequestInit) => { headers.push(init.headers as Record<string, string>);
        return new Response(JSON.stringify([{ id: 1, name: "PAC", company: { name: "Correios" }, price: "10.00", delivery_time: 3 }]), { status: 200 }); }) as unknown as typeof fetch;
      const pkgs = [{ weightGrams: 2000, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }];
      const out = await new MelhorEnvioProvider("token", false, f, "sem-email").quote({ originZip: "01001000", destinationZip: "04567000", packages: pkgs, subtotalCents: 4975 });
      expect(out).toHaveLength(1);
      expect(headers[0]["User-Agent"]).toBe("Infinity Technology");
    } finally { spy.mockRestore(); }
  });

  it("retirada só aparece quando o endereço está configurado (C6)", async () => {
    const p = new PickupProvider();
    expect(await p.isConfigured()).toBe(false);
    expect(await p.quote()).toEqual([]);
    await updateSetting(admin, "store.pickup_address", "Rua da Loja, 100 — São Paulo/SP");
    const [opt] = await p.quote();
    expect(opt).toMatchObject({ serviceCode: "pickup", priceCents: 0, etaDays: null });
    // decisão 11 do dono (plano da retirada expressa, §10): o endereço só aparece na página do pedido, com o pagamento aprovado
    expect(opt.note).not.toContain("Rua da Loja");
    expect(JSON.stringify(opt)).not.toContain("Rua da Loja");
    expect(opt.note).toMatch(/depois do pagamento aprovado/);
  });

  it("cotação do serviço: opções ordenadas por preço, cache por CEP+volumes, fallback marcado", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    const r = await Ship.quoteShipping("04567-000", packages, subtotalCents);
    expect(r.options.map((o) => o.providerId)).toContain("internal_table");
    expect(r.options.map((o) => o.providerId)).toContain("pickup");
    expect(r.options[0].priceCents).toBeLessThanOrEqual(r.options[r.options.length - 1].priceCents);
    expect(r.usedFallback).toBe(true);
    // cache: alterar a tabela não muda a cotação até limpar
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { isActive: false } });
    const cached = await Ship.quoteShipping("04567-000", packages, subtotalCents);
    expect(cached.options.map((o) => o.providerId)).toContain("internal_table");
    Ship.clearShippingCache();
    const fresh = await Ship.quoteShipping("04567-000", packages, subtotalCents);
    expect(fresh.options.map((o) => o.providerId)).not.toContain("internal_table");
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { isActive: true } });
    Ship.clearShippingCache();
  });

  it("escolha do cliente é revalidada: opção inexistente é recusada, preço enviado é ignorado", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    await expect(Ship.resolveSelectedOption("04567-000", packages, subtotalCents, "melhorenvio:999")).rejects.toThrow(/não está mais disponível/);
    await expect(Ship.resolveSelectedOption("04567-000", packages, subtotalCents, null)).rejects.toThrow(/Escolha uma forma/);
    const opt = await Ship.resolveSelectedOption("04567-000", packages, subtotalCents, "internal_table:table");
    expect(opt.priceCents).toBe(2500); // preço do servidor
  });

  it("checkout usa o frete cotado no total; preço de frete enviado pelo navegador é ignorado", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 2);
    const summary = await getCheckoutSummary(t, null, "04567-000");
    expect(summary.shippingOptions.map((o) => o.id)).toContain("internal_table:table");
    const r = await placeOrder(t, null, { ...DADOS, shippingOptionId: "internal_table:table", shippingCents: 1, totalCents: 1 } as never);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.subtotalCents).toBe(9950);
    expect(o.shippingCents).toBe(2500);
    expect(o.totalCents).toBe(12450);
    expect(o.shippingSelected).toMatchObject({ provider: "internal_table", serviceCode: "table", costCents: 2500, estimated: true, provisional: false });
  });

  it("retirada: frete zero no pedido", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "retirada@exemplo.com", shippingOptionId: "pickup:pickup" });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.shippingCents).toBe(0);
    expect(o.totalCents).toBe(o.subtotalCents);
    expect(o.shippingSelected).toMatchObject({ provider: "pickup" });
  });

  it("SEM cotação: por padrão a finalização é bloqueada com mensagem clara — nunca vira frete grátis", async () => {
    await updateSetting(admin, "store.origin_zip", "[CONFIGURAR_CEP_ORIGEM]");
    Ship.clearShippingCache();
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    await expect(Ship.resolveSelectedOption("04567-000", packages, subtotalCents, null)).rejects.toThrow(Ship.ShippingUnavailableError);
    await expect(placeOrder(t, null, { ...DADOS, email: "semfrete@exemplo.com" })).rejects.toThrow(/não é possível finalizar/i);
    expect(await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: "semfrete@exemplo.com" } } })).toBe(0);
    expect((await Cart.getCart(t)).lines).toHaveLength(1); // carrinho preservado
  });

  it("SEM cotação com 'a combinar' habilitado pela loja: pedido sai marcado not_quoted, não como frete grátis", async () => {
    await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
    Ship.clearShippingCache();
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "acombinar@exemplo.com" });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.shippingCents).toBe(0);
    expect(o.shippingSelected).toMatchObject({ provider: "provisional", priceStatus: "not_quoted", provisional: true, etaDays: null });
    expect((o.shippingSelected as { priceStatus: string }).priceStatus).not.toBe("free"); // zero ≠ grátis
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "order.placed", entityId: r.orderId } });
    expect(log.after).toMatchObject({ shippingPriceStatus: "not_quoted" });
    await updateSetting(admin, "checkout.allow_unquoted_shipping", false);
    await updateSetting(admin, "store.origin_zip", "01001-000");
    Ship.clearShippingCache();
  });

  it("frete grátis REAL (regra da tabela e retirada) é marcado como 'free' e permite shippingCents = 0", async () => {
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 100000, priceCents: 2500, etaDays: 3 }], freeAboveCents: 5000 } } });
    Ship.clearShippingCache();
    const t = T(); await Cart.addItem(t, null, off100, 3); // 149,25 > 50,00 → grátis pela regra
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    const opt = await Ship.resolveSelectedOption("04567-000", packages, subtotalCents, "internal_table:table");
    expect(opt).toMatchObject({ priceCents: 0, priceStatus: "free" });
    const r = await placeOrder(t, null, { ...DADOS, email: "gratis@exemplo.com", shippingOptionId: "internal_table:table" });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.shippingCents).toBe(0);
    expect(o.shippingSelected).toMatchObject({ priceStatus: "free", provisional: false });
    expect(o.totalCents).toBe(o.subtotalCents);
    // retirada também é grátis REAL
    const t2 = T(); await Cart.addItem(t2, null, off100, 1);
    const p2 = await Ship.packagesForCart(t2);
    const pickup = await Ship.resolveSelectedOption("04567-000", p2.packages, p2.subtotalCents, "pickup:pickup");
    expect(pickup).toMatchObject({ priceCents: 0, priceStatus: "free" });
  });

  it("Melhor Envio indisponível + tabela válida usa a tabela; sem faixa válida não inventa preço", async () => {
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 100000, priceCents: 2500, etaDays: 3 }] } } });
    Ship.clearShippingCache();
    const pkgs = [{ weightGrams: 2000, heightMm: 50, widthMm: 100, lengthMm: 150, quantity: 1, unitPriceCents: 4975 }];
    const comTabela = await Ship.quoteShipping("04567-000", pkgs, 4975); // ME sem credenciais nesta suíte
    expect(comTabela.usedFallback).toBe(true);
    expect(comTabela.options.find((o) => o.providerId === "internal_table")).toMatchObject({ priceCents: 2500, priceStatus: "quoted" });
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [] } } });
    await updateSetting(admin, "store.pickup_address", "[CONFIGURAR_RETIRADA]");
    Ship.clearShippingCache();
    const semTabela = await Ship.quoteShipping("04567-000", pkgs, 4975);
    expect(semTabela.options).toEqual([]);
    expect(semTabela.unavailableReason).toBeTruthy();
    expect(semTabela.options.some((o) => o.priceCents === 0)).toBe(false); // nada de R$ 0 fabricado
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 100000, priceCents: 2500, etaDays: 3 }] } } });
    await updateSetting(admin, "store.pickup_address", "Rua da Loja, 100 — São Paulo/SP");
    Ship.clearShippingCache();
  });

  it("cliente malicioso: shippingCents/totalCents/freightPrice enviados são ignorados; opção inexistente não cria pedido", async () => {
    for (const payload of [{ shippingCents: 1 }, { shippingCents: 0 }, { shippingCents: 999999 }, { totalCents: 1 }, { freightPrice: 0, shippingPrice: 0 }]) {
      const t = T(); await Cart.addItem(t, null, off100, 2);
      const r = await placeOrder(t, null, { ...DADOS, email: `mal-${Object.keys(payload)[0]}-${Object.values(payload)[0]}@exemplo.com`, shippingOptionId: "internal_table:table", ...payload } as never);
      const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
      expect(o.shippingCents).toBe(2500);
      expect(o.subtotalCents).toBe(9950);
      expect(o.totalCents).toBe(12450);
    }
    const t = T(); await Cart.addItem(t, null, off100, 1);
    await expect(placeOrder(t, null, { ...DADOS, email: "inexistente@exemplo.com", shippingOptionId: "melhorenvio:404" })).rejects.toThrow(/não está mais disponível/);
    expect(await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: "inexistente@exemplo.com" } } })).toBe(0);
  });

  it("preço mudou entre a cotação e a finalização: vale o preço novo, nunca o antigo", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    const antes = await Ship.quoteShipping("04567-000", packages, subtotalCents);
    expect(antes.options.find((o) => o.providerId === "internal_table")!.priceCents).toBe(2500);
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 100000, priceCents: 3900, etaDays: 3 }] } } });
    Ship.clearShippingCache();
    const r = await placeOrder(t, null, { ...DADOS, email: "precomudou@exemplo.com", shippingOptionId: "internal_table:table" });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.shippingCents).toBe(3900);
    expect(o.totalCents).toBe(o.subtotalCents + 3900);
  });

  it("opção que deixou de existir entre cotação e finalização falha com segurança (sem pedido)", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { isActive: false } });
    Ship.clearShippingCache();
    await expect(placeOrder(t, null, { ...DADOS, email: "sumiu@exemplo.com", shippingOptionId: "internal_table:table" })).rejects.toThrow(/não está mais disponível/);
    expect(await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: "sumiu@exemplo.com" } } })).toBe(0);
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { isActive: true } });
    Ship.clearShippingCache();
  });

  it("idempotência continua valendo com frete: retry não duplica pedido nem recobra frete", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const key = crypto.randomUUID();
    const a = await placeOrder(t, null, { ...DADOS, email: "idemfrete@exemplo.com", shippingOptionId: "internal_table:table", idempotencyKey: key });
    const b = await placeOrder(t, null, { ...DADOS, email: "idemfrete@exemplo.com", shippingOptionId: "internal_table:table", idempotencyKey: key });
    expect(b.orderId).toBe(a.orderId); expect(b.reused).toBe(true);
    expect(await db.order.count({ where: { idempotencyKey: key } })).toBe(1);
    expect(a.totalCents).toBe(b.totalCents);
  });
});
