/**
 * R-232 — a imagem pronta do link, o botão do cliente e o endereço público. Serviço, action e rota reais, banco `_test`.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, ctx, setupStore } from "./helpers/stage25";

const h = vi.hoisted(() => ({ ip: null as string | null, token: "", failPhotos: false, failNames: false, delayMs: 0, builds: 0, redirected: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { h.redirected = to; } }));
vi.mock("@/lib/request-ip", () => ({ trustedRequestIp: async () => h.ip }));
// a rota da imagem lê o IP pela origem confiável; aqui a política é a do cabeçalho do servidor da frente
vi.mock("@/lib/client-ip", async (original) => ({ ...(await original<typeof import("@/lib/client-ip")>()), rateLimitIpKey: (h: Headers) => h.get("x-real-ip") }));
vi.mock("@/modules/cart/cart.session", () => ({ ensureCartToken: async () => h.token, readCartToken: async () => h.token }));
// o desenho real, com interruptores para simular falha e demora
vi.mock("@/modules/shared-cart/share-card", async (original) => {
  const real = await original<typeof import("@/modules/shared-cart/share-card")>();
  return {
    ...real,
    renderPhotoCard: async (items: Parameters<typeof real.renderPhotoCard>[0]) => {
      h.builds++;
      if (h.delayMs) await new Promise((r) => setTimeout(r, h.delayMs));
      if (h.failPhotos) throw new Error("falha simulada");
      return real.renderPhotoCard(items);
    },
    renderNamesCard: async (items: Parameters<typeof real.renderNamesCard>[0]) => {
      if (h.failNames) throw new Error("falha simulada");
      return real.renderNamesCard(items);
    },
  };
});

const S = await import("@/modules/shared-cart/shared-cart.service");
const Store = await import("@/modules/shared-cart/card-store");
const { reserveCard, neutralCard, moreText } = await import("@/modules/shared-cart/share-card");
const { addSharedCartAction } = await import("@/app/(storefront)/separado/[codigo]/actions");
const { GET } = await import("@/app/(storefront)/separado/[codigo]/imagem/[versao]/route");
const { uploadRoot } = await import("@/integrations/storage/local/local-storage");
const Cart = await import("@/modules/cart/cart.service");
const { setChannelPrice } = await import("@/modules/pricing/pricing.service");
const { assertCartWrite } = await import("@/modules/cart/write-limit");
const { checkoutConfig } = await import("@config/checkout");
const { sharedCartConfig } = await import("@config/shared-cart");

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

let photoDir = "";
let ipN = 0; const novoIp = () => `198.51.100.${++ipN}`;
const criar = () => S.createSharedCart(admin, { name: "Interno", validityDays: 7, items: [{ offerId: ctx.off100, quantity: 2 }] });
const baixar = async (code: string, ip = novoIp()) => {
  const res = await GET(new Request("http://loja.test/x", { headers: { "x-real-ip": ip } }), { params: Promise.resolve({ codigo: code, versao: "v" }) });
  return { status: res.status, type: res.headers.get("content-type"), data: Buffer.from(await res.arrayBuffer()) };
};
const clicar = async (code: string) => { const fd = new FormData(); fd.set("code", code); h.redirected = ""; const r = await addSharedCartAction({}, fd); return { error: r?.error ?? null, redirected: h.redirected }; };
const semFoto = async () => { await db.productImage.updateMany({ where: { productId: ctx.productId }, data: { url: "/uploads/teste.jpg" } }); };
const comFoto = async () => {
  await mkdir(photoDir, { recursive: true });
  await writeFile(path.join(photoDir, "r232.png"), await sharp({ create: { width: 400, height: 400, channels: 3, background: "#c0392b" } }).png().toBuffer());
  await db.productImage.updateMany({ where: { productId: ctx.productId }, data: { url: `/uploads/products/${ctx.productId}/r232.png` } });
};

beforeAll(async () => { await truncateAll(); await setupStore(); photoDir = path.join(uploadRoot(), "products", ctx.productId); });
afterEach(async () => { Object.assign(h, { ip: null, failPhotos: false, failNames: false, delayMs: 0, builds: 0 }); Store.cardTiming.timeoutMs = 8_000; await semFoto(); });
afterAll(async () => { await rm(photoDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect(); });

describe("R-232 — a imagem pronta", () => {
  it("nasce com o link; o endereço público entrega os MESMOS bytes, também depois de a foto sumir", async () => {
    await comFoto();
    const { id, code } = await criar();
    const guardada = (await Store.storedCard(id))!;
    expect(guardada.kind).toBe("fotos");
    expect(await sharp(guardada.data).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
    expect(guardada.data.length).toBeLessThan(300_000);
    await rm(path.join(photoDir, "r232.png"));                       // como depois de reiniciar, sem poder refazer igual
    const r = await baixar(code);
    expect(r).toMatchObject({ status: 200, type: "image/jpeg" });
    expect(r.data.equals(guardada.data)).toBe(true);
    expect((await S.getSharedCart(admin, id))!.card).toEqual({ version: guardada.version, kind: "fotos" });
  });

  it("sem nenhuma foto boa: cartão com nomes e quantidades", async () => {
    const { id } = await criar();
    expect((await Store.storedCard(id))!.kind).toBe("nomes");
  });

  it("montagem que falha: entra a reserva fixa; o painel tenta de novo e a imagem nova tem endereço novo", async () => {
    h.failPhotos = true; h.failNames = true;
    const { id } = await criar();
    const reserva = (await Store.storedCard(id))!;
    expect(reserva.kind).toBe("loja");
    expect(reserva.data.equals(await reserveCard())).toBe(true);
    h.failPhotos = false; h.failNames = false;
    const c = (await S.getSharedCart(admin, id))!;
    expect(c.card!.kind).toBe("nomes");
    expect(c.card!.version).not.toBe(reserva.version);
  });

  it("demorou demais: entrega a fixa SEM guardar; a montagem termina e guarda a certa", async () => {
    const { id, code } = await criar();
    await db.sharedCartCard.delete({ where: { sharedCartId: id } });
    Store.cardTiming.timeoutMs = 50; h.delayMs = 700;
    const r = await baixar(code);
    expect(r.data.equals(await reserveCard())).toBe(true);
    expect(await Store.storedCard(id)).toBeNull();
    await new Promise((ok) => setTimeout(ok, 2_500));
    expect((await Store.storedCard(id))!.kind).toBe("nomes");
  });

  it("visitas ao mesmo tempo montam UMA vez só", async () => {
    const { id, code } = await criar();
    await db.sharedCartCard.delete({ where: { sharedCartId: id } });
    h.builds = 0; h.delayMs = 200;
    const rs = await Promise.all(Array.from({ length: 6 }, () => baixar(code)));
    expect(h.builds).toBe(1);
    expect(new Set(rs.map((r) => r.data.toString("base64"))).size).toBe(1);
  });

  it("\"Montar imagem de novo\" é só de quem pode, refaz e muda o endereço", async () => {
    const { id } = await criar();
    const antes = (await Store.storedCard(id))!;
    await expect(S.rebuildSharedCard(atendimento, id)).rejects.toThrow(/permiss/i);
    await comFoto();
    await S.rebuildSharedCard(admin, id);
    const depois = (await Store.storedCard(id))!;
    expect(depois.kind).toBe("fotos");
    expect(depois.version).not.toBe(antes.version);
  });

  it("desligar apaga a imagem; vencido é apagado pela limpeza; os dois passam a mostrar a imagem da loja", async () => {
    const desligado = await criar(), vencido = await criar();
    await S.disableSharedCart(admin, desligado.id);
    expect(await Store.storedCard(desligado.id)).toBeNull();
    await db.sharedCart.update({ where: { id: vencido.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await Store.purgeSharedCartCards()).toBeGreaterThanOrEqual(1);
    expect(await Store.storedCard(vencido.id)).toBeNull();
    for (const code of [desligado.code, vencido.code, "A".repeat(22)]) expect((await baixar(code)).data.equals(await neutralCard())).toBe(true);
    expect(await db.sharedCartCard.count({ where: { sharedCartId: { in: [desligado.id, vencido.id] } } })).toBe(0);
  });

  it("link criado com o desenho antigo: a imagem guardada é refeita e ganha endereço novo, sem mexer no link", async () => {
    await comFoto();
    const { id, code } = await criar();
    await db.sharedCartCard.update({ where: { sharedCartId: id }, data: { version: "0123456789ab" } });   // como estava guardada antes
    expect(await Store.storedCardVersion(id)).toBeNull();
    expect((await baixar(code)).status).toBe(200);
    const nova = (await Store.storedCard(id))!;
    expect(nova.version).toMatch(/^v2-[0-9a-f]{12}$/);
    expect((await db.sharedCart.findUniqueOrThrow({ where: { id } })).code).toBe(code);
  });
  it("textos da imagem: \"e mais N produtos\"", () => {
    expect([moreText(1), moreText(2)]).toEqual(["e mais 1 produto", "e mais 2 produtos"]);
  });
});

describe("R-232 — a montagem não depende de fora", () => {
  it("nome com sinal que a fonte não tem: monta sem buscar nada na internet", async () => {
    const busca = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("sem internet"));
    try {
      const real = await vi.importActual<typeof import("@/modules/shared-cart/share-card")>("@/modules/shared-cart/share-card");
      const data = await real.renderNamesCard([{ name: "Resistor 10 Ω → P2.5 ✅ 電源 ⌀ Kő", amount: "2 unidades", imageUrl: null }]);
      expect((await sharp(data).metadata()).format).toBe("jpeg");
      expect(busca.mock.calls.map((c) => String(c[0]))).toEqual([]);
    } finally { busca.mockRestore(); }
  });

  it("o que a fonte não tem é trocado ou omitido", async () => {
    const { printable } = await import("@/modules/shared-cart/share-card");
    expect(printable("Resistor 10 Ω → P2.5 ✅ 電源 Kő")).toBe("Resistor 10 ohm -> P2.5 Ko");
    expect(printable("Cabo 1,5 mm² — 3×0,75 · “novo” ação")).toBe("Cabo 1,5 mm² — 3×0,75 · “novo” ação");
    expect(printable("電源")).toBe("Produto");
  });

  it("montagem presa não segura a vaga para sempre: o link seguinte tem a imagem dele", async () => {
    const antes = Store.cardTiming.deadlineMs;
    Store.cardTiming.timeoutMs = 300; Store.cardTiming.deadlineMs = 800; h.delayMs = 20_000;
    try {
      await criar(); await criar();                    // as duas vagas ficam presas
      h.delayMs = 0;
      await new Promise((r) => setTimeout(r, 1_200));
      Store.cardTiming.timeoutMs = 8_000;
      const { id } = await criar();
      expect((await Store.storedCard(id))?.kind).toBe("nomes");
    } finally { Store.cardTiming.deadlineMs = antes; }
  });
});

describe("R-232 — o botão do cliente e os limites", () => {
  it("abrir a imagem não grava carrinho; o botão grava uma vez e leva ao carrinho", async () => {
    const { code } = await criar();
    const antes = await db.cart.count();
    await baixar(code);
    expect(await db.cart.count()).toBe(antes);
    h.token = Cart.newCartToken();
    expect(await clicar(code)).toEqual({ error: null, redirected: "/carrinho" });
    expect((await db.cartItem.findFirstOrThrow({ where: { cart: { sessionToken: h.token } } })).quantity).toBe(2);
  });

  it("nenhum disponível: diz o texto aprovado e não redireciona", async () => {
    const { code } = await criar();
    await db.productOffer.update({ where: { id: ctx.off100 }, data: { isActive: false } });
    try {
      h.token = Cart.newCartToken();
      expect(await clicar(code)).toEqual({ error: "Nenhum destes produtos está disponível agora.", redirected: "" });
    } finally { await db.productOffer.update({ where: { id: ctx.off100 }, data: { isActive: true } }); }
  });

  it("o botão conta UMA alteração no limite do carrinho (R-236)", async () => {
    const { code } = await criar();
    h.token = Cart.newCartToken();
    for (let i = 0; i < checkoutConfig.cartWrites.perCart.max; i++) expect((await clicar(code)).error).toBeNull();
    expect((await clicar(code)).error).toMatch(/Muitas alterações seguidas/);
  });

  it("link com o máximo de linhas da loja entra inteiro e conta UMA alteração só", async () => {
    const max = checkoutConfig.maxItemsPerCart;
    const items: { offerId: string; quantity: number }[] = [];
    for (let packQty = 2; items.length < max; packQty++) {
      const o = await db.productOffer.create({ data: { productId: ctx.productId, packQty, label: `${packQty} unidades` } });
      await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 100 });
      items.push({ offerId: o.id, quantity: 1 });
    }
    const { code } = await S.createSharedCart(admin, { name: "Cheio", validityDays: 7, items });
    h.token = Cart.newCartToken();
    expect(await clicar(code)).toEqual({ error: null, redirected: "/carrinho" });
    expect(await db.cartItem.count({ where: { cart: { sessionToken: h.token } } })).toBe(max);
    for (let i = 1; i < checkoutConfig.cartWrites.perCart.max; i++) assertCartWrite(h.token, null);   // sobrou tudo menos uma
    expect(() => assertCartWrite(h.token, null)).toThrow(/Muitas alterações seguidas/);
  });

  it("o link, a página e a imagem não levam o código do carrinho de ninguém", async () => {
    const { id, code } = await criar();
    h.token = Cart.newCartToken();
    expect((await clicar(code)).redirected).toBe("/carrinho");
    const guardado = JSON.stringify([code, await S.viewSharedCart(code), await db.sharedCart.findUnique({ where: { id }, include: { items: true } })]);
    expect(guardado).not.toContain(h.token);
    expect((await baixar(code)).data.includes(Buffer.from(h.token))).toBe(false);
  });

  it("muitos códigos errados do mesmo IP param de consultar; um link que vale, de outro IP, segue", async () => {
    const ip = novoIp();
    for (let i = 0; i < sharedCartConfig.limits.unknownCode.max; i++) expect((await baixar("B".repeat(22), ip)).status).toBe(200);
    expect((await baixar("B".repeat(22), ip)).status).toBe(429);
    const { code } = await criar();
    expect((await baixar(code)).status).toBe(200);
  });
});

describe("R-232 — a página do link", () => {
  const meta = async (codigo: string) => {
    const { generateMetadata } = await import("@/app/(storefront)/separado/[codigo]/page");
    return generateMetadata({ params: Promise.resolve({ codigo }) });
  };
  const imagemDe = (m: Awaited<ReturnType<typeof meta>>) => String((m.openGraph!.images as { url: string }[])[0].url);

  it("fora do índice, sem repassar o endereço, e a imagem leva a versão guardada", async () => {
    const { id, code } = await criar();
    const m = await meta(code);
    expect(m.robots).toMatchObject({ index: false, follow: false });
    expect(m.referrer).toBe("no-referrer");
    expect(imagemDe(m)).toMatch(new RegExp(`^https?://.+/separado/${code}/imagem/${(await Store.storedCard(id))!.version}$`));
    expect(JSON.stringify(m)).not.toContain("Interno");
    expect(imagemDe(await meta("C".repeat(22)))).toMatch(/\/imagem\/loja$/);
  });

  it("o Google não carrega nesta página (lista fechada)", async () => {
    const { adsPagePath } = await import("@/modules/conversion-measurement/config");
    expect(adsPagePath(`/separado/${"C".repeat(22)}`)).toBeNull();
  });
});

describe("R-232 — tetos", () => {
  it("imagem acima do teto não é guardada: o banco recusa", async () => {
    const { id } = await criar();
    const grande = new Uint8Array(sharedCartConfig.maxImageBytes + 1);
    await expect(db.sharedCartCard.update({ where: { sharedCartId: id }, data: { data: grande } })).rejects.toThrow();
  });

  it("teto de links valendo, também com pedidos ao mesmo tempo; desligar libera lugar", async () => {
    await db.sharedCart.deleteMany();
    const teto = sharedCartConfig.maxActiveLinks;
    await db.sharedCart.createMany({ data: Array.from({ length: teto - 1 }, (_, i) => ({ code: `cheio-${String(i).padStart(16, "0")}`, name: "x", createdById: admin.id, expiresAt: new Date(Date.now() + 86_400_000) })) });
    const r = await Promise.allSettled([criar(), criar()]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(criar()).rejects.toThrow(S.TOO_MANY_LINKS);
    expect(await db.sharedCart.count()).toBe(teto);
    await db.sharedCart.updateMany({ where: { code: "cheio-0000000000000000" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(criar()).resolves.toBeTruthy();
  });
});
