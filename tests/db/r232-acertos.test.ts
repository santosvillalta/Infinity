/**
 * R-232 — acertos da revisão: lista completa dos links que valem, teto de quantidade por linha, o que conta no limite de códigos errados
 * e o aviso do que não entrou no carrinho. Serviço, action e rota reais, banco `_test`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, setupStore } from "./helpers/stage25";

const h = vi.hoisted(() => ({ token: "", redirected: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { h.redirected = to; } }));
vi.mock("@/lib/request-ip", () => ({ trustedRequestIp: async () => null }));
vi.mock("@/lib/client-ip", async (original) => ({ ...(await original<typeof import("@/lib/client-ip")>()), rateLimitIpKey: (x: Headers) => x.get("x-real-ip") }));
vi.mock("@/modules/cart/cart.session", () => ({ ensureCartToken: async () => h.token, readCartToken: async () => h.token }));

const S = await import("@/modules/shared-cart/shared-cart.service");
const Cart = await import("@/modules/cart/cart.service");
const { addSharedCartAction } = await import("@/app/(storefront)/separado/[codigo]/actions");
const { GET } = await import("@/app/(storefront)/separado/[codigo]/imagem/[versao]/route");
const { setChannelPrice } = await import("@/modules/pricing/pricing.service");
const { recordMovement } = await import("@/modules/inventory/inventory.service");
const { sharedCartConfig } = await import("@config/shared-cart");
const { checkoutConfig } = await import("@config/checkout");
const { quantityLimits } = await import("@config/quantity-limits");

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

const ofertas: string[] = [];
const criar = (offerIds: string[], quantity = 1) => S.createSharedCart(admin, { name: "Acertos", validityDays: 7, items: offerIds.map((offerId) => ({ offerId, quantity })) });
const clicar = async (code: string) => { const fd = new FormData(); fd.set("code", code); h.redirected = ""; const r = await addSharedCartAction({}, fd); return { error: r?.error ?? null, redirected: h.redirected }; };
const baixar = async (code: string, ip: string) => (await GET(new Request("http://loja.test/x", { headers: { "x-real-ip": ip } }), { params: Promise.resolve({ codigo: code, versao: "v" }) })).status;

beforeAll(async () => {
  await truncateAll(); await setupStore();
  for (let n = 0; n < checkoutConfig.maxItemsPerCart + 3; n++) {
    const p = await db.product.create({ data: { sku: `ACERTO-${n}`, name: `Peça ${n}`, slug: `acerto-${n}`, status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
    const o = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
    await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1 });
    await recordMovement(admin, { productId: p.id, type: "in_", quantity: 1000 });
    ofertas.push(o.id);
  }
});
beforeEach(async () => { h.token = Cart.newCartToken(); await db.productOffer.updateMany({ where: { id: { in: ofertas } }, data: { isActive: true } }); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-232 — o aviso do que não entrou no carrinho", () => {
  it("item que ficou indisponível depois de abrir a página: leva ao carrinho dizendo quantos ficaram de fora", async () => {
    const { code } = await criar(ofertas.slice(0, 3));
    await db.productOffer.update({ where: { id: ofertas[1]! }, data: { isActive: false } });
    expect(await clicar(code)).toEqual({ error: null, redirected: "/carrinho?indisponiveis=1" });
  });

  it("carrinho no limite de itens: o que não coube é contado à parte", async () => {
    const max = checkoutConfig.maxItemsPerCart;
    for (const offerId of ofertas.slice(0, max - 1)) await Cart.addItem(h.token, null, offerId, 1);
    const { code } = await criar(ofertas.slice(max - 1, max + 2));                  // 3 itens novos, 1 lugar
    expect(await clicar(code)).toEqual({ error: null, redirected: "/carrinho?sem-lugar=2" });
  });

  it("carrinho cheio e nada novo cabe: vai ao carrinho com o aviso do limite, não com \"nenhum disponível\"", async () => {
    const max = checkoutConfig.maxItemsPerCart;
    for (const offerId of ofertas.slice(0, max)) await Cart.addItem(h.token, null, offerId, 1);
    const { code } = await criar(ofertas.slice(max, max + 2));
    expect(await clicar(code)).toEqual({ error: null, redirected: "/carrinho?sem-lugar=2" });
  });

  it("entrou tudo: sem aviso", async () => {
    const { code } = await criar(ofertas.slice(0, 2));
    expect(await clicar(code)).toEqual({ error: null, redirected: "/carrinho" });
  });

  it("os textos aprovados pelo dono, no singular e no plural", async () => {
    const { leftOutTexts } = await import("@/components/store/shared-cart/left-out-model");
    expect(leftOutTexts({ indisponiveis: "1" })).toEqual(["1 produto não entrou no carrinho, porque ficou indisponível."]);
    expect(leftOutTexts({ indisponiveis: "2", "sem-lugar": "1" })).toEqual(["2 produtos não entraram no carrinho, porque ficaram indisponíveis.", "O carrinho chegou ao limite de itens, e 1 produto não entrou."]);
    expect(leftOutTexts({ "sem-lugar": "3" })).toEqual(["O carrinho chegou ao limite de itens, e 3 produtos não entraram."]);
    // endereço adulterado: nada aparece
    for (const x of ["0", "-1", "1.5", "abc", "999999", ["1", "2"]]) expect(leftOutTexts({ indisponiveis: x, "sem-lugar": x })).toEqual([]);
  });
});

describe("R-232 — a lista do painel", () => {
  it("todos os links que valem aparecem primeiro, mesmo passando do tamanho da lista; depois os desligados mais recentes", async () => {
    await db.sharedCart.deleteMany({});
    const desligado = await criar([ofertas[0]!]);
    await S.disableSharedCart(admin, desligado.id);
    const valendo = [];
    for (let i = 0; i < sharedCartConfig.listSize + 5; i++) valendo.push((await criar([ofertas[0]!])).id);
    const lista = await S.listSharedCarts(admin);
    expect(lista.filter((c) => c.status === "active").map((c) => c.id).sort()).toEqual([...valendo].sort());
    expect(lista.slice(0, valendo.length).every((c) => c.status === "active")).toBe(true);
    expect(lista.at(-1)!.id).toBe(desligado.id);
  });
});

describe("R-232 — limites", () => {
  it("quantidade acima do teto por linha da loja não vira link", async () => {
    await db.sharedCart.deleteMany({});
    // item de unidade sob encomenda e de um centavo: nenhum outro teto o seguraria
    const { productId } = await db.productOffer.findUniqueOrThrow({ where: { id: ofertas[0]! } });
    await db.product.update({ where: { id: productId }, data: { allowBackorder: true } });
    await expect(criar([ofertas[0]!], quantityLimits.maxPerLine + 1)).rejects.toThrow(/quantidade máxima por linha/);
    expect(await db.sharedCart.count()).toBe(0);
    await db.product.update({ where: { id: productId }, data: { allowBackorder: false } });
  });

  it("abrir de novo um link desligado não conta como código errado; código que nunca existiu conta", async () => {
    await db.sharedCart.deleteMany({});
    const morto = await criar([ofertas[0]!]), vivo = await criar([ofertas[0]!]);
    await S.disableSharedCart(admin, morto.id);
    const ip = "203.0.113.77";
    for (let i = 0; i < sharedCartConfig.limits.unknownCode.max + 5; i++) expect(await baixar(morto.code, ip)).toBe(200);
    expect(await baixar(vivo.code, ip)).toBe(200);
    for (let i = 0; i < sharedCartConfig.limits.unknownCode.max; i++) await baixar("C".repeat(22), ip);
    expect(await baixar("C".repeat(22), ip)).toBe(429);
  });
});

describe("R-232 — tarefa automática", () => {
  it("a limpeza das imagens está no executor, uma vez, com trava própria", async () => {
    const { JOBS } = await import("@/jobs/runner");
    expect(JOBS.filter((j) => j.name === "shared-cart-cards")).toHaveLength(1);
    expect(new Set(JOBS.map((j) => j.lockKey)).size).toBe(JOBS.length);
  });
});

describe("R-232 — duplicar e a página do link", () => {
  it("\"Duplicar\" diz quantos produtos saíram da loja (texto aprovado)", async () => {
    const { notCopiedText } = await import("@/components/store/shared-cart/left-out-model");
    expect(notCopiedText(1)).toBe("1 produto saiu da loja e não foi copiado.");
    expect(notCopiedText(2)).toBe("2 produtos saíram da loja e não foram copiados.");
  });

  it("a página do link sai com o cabeçalho que pede para não indexar", async () => {
    const config = (await import("../../next.config")).default;
    const rules = await config.headers!();
    const rule = rules.find((r) => r.source === "/separado/:codigo");
    expect(rule?.headers).toContainEqual({ key: "X-Robots-Tag", value: "noindex" });
  });
});
