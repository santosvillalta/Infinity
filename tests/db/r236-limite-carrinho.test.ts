/**
 * R-236 — limite de alterações seguidas no carrinho — e R-238 parte 1 — texto do produto que saiu do carrinho.
 * Desenho: docs/03-funcionalidades/R-236_LIMITE_CARRINHO.md. Pelas server actions reais, banco `_test`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";

// a action como o Next a chama: cookie, sessão e IP substituídos (o IP vem SÓ da origem confiável — R-33)
const h = vi.hoisted(() => ({ ip: null as string | null, token: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/request-ip", () => ({ trustedRequestIp: async () => h.ip }));
vi.mock("@/lib/customer-session", () => ({ currentCustomer: async () => null }));
vi.mock("@/modules/analytics/session", () => ({ analyticsContext: async () => ({}) }));
vi.mock("@/modules/analytics/collect", () => ({ recordServerEvent: async () => undefined }));
vi.mock("@/modules/cart/cart.session", () => ({ ensureCartToken: async () => h.token, readCartToken: async () => h.token }));
const { addToCartAction, buyNowAction, updateCartQuantityAction, removeCartLineAction } = await import("@/app/(storefront)/carrinho/actions");
import { admin, ctx, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { checkoutConfig } from "@config/checkout";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const LIMITE = "Muitas alterações seguidas no carrinho. Aguarde um instante e tente de novo.";
const SAIU = "Este produto não está mais no seu carrinho. Atualize a página para ver os itens atuais.";
const porCarrinho = () => checkoutConfig.cartWrites.perCart.max;
const porIp = () => checkoutConfig.cartWrites.perIp.max;

let ipN = 0; const novoIp = () => `203.0.113.${++ipN}`;
const form = (offerId: string, quantity: number) => { const fd = new FormData(); fd.set("offerId", offerId); fd.set("quantity", String(quantity)); return fd; };
const adicionar = async (offerId = ctx.off100, q = 1) => (await addToCartAction({}, form(offerId, q))).error ?? null;
const comprarAgora = async (offerId = ctx.off100, q = 1) => (await buyNowAction({}, form(offerId, q)))?.error ?? null;
const mudar = async (q: number, offerId = ctx.off100) => (await updateCartQuantityAction(offerId, q)).error ?? null;
const quantidade = async (token: string, offerId = ctx.off100) => (await db.cartItem.findFirst({ where: { offerId, cart: { sessionToken: token } } }))?.quantity ?? null;
/** carrinho com 1 item, gravado direto pelo serviço (não passa pelo limite) */
async function carrinho() { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1); h.token = t; return t; }
/** gasta o limite inteiro do carrinho atual alterando a quantidade */
async function gastar(n = porCarrinho()) { for (let i = 0; i < n; i++) expect(await mudar((i % 2) + 1)).toBeNull(); }

beforeAll(async () => { await truncateAll(); await setupStore(); });
afterEach(() => { vi.restoreAllMocks(); h.ip = null; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-236 — por carrinho", () => {
  it("dentro do limite grava; a gravação seguinte é recusada com o texto aprovado, sem abrir transação nem mudar nada", async () => {
    const t = await carrinho(); await gastar();
    const antes = await quantidade(t);
    const real = db.$transaction; const tx = vi.fn(); db.$transaction = tx as never;   // qualquer transação aberta apareceria aqui
    try {
    expect(await mudar(9)).toBe(LIMITE);
    expect(await adicionar()).toBe(LIMITE);
    } finally { db.$transaction = real; }
    expect(tx).not.toHaveBeenCalled();
    expect(await quantidade(t)).toBe(antes);
  });

  it("adicionar e mudar a quantidade contam juntos", async () => {
    await carrinho();
    for (let i = 0; i < porCarrinho(); i++) expect(await [() => adicionar(), () => mudar(2)][i % 2]!()).toBeNull();
    expect(await mudar(3)).toBe(LIMITE);
  });

  it("passado o minuto, volta a gravar", async () => {
    const t = await carrinho(); await gastar();
    expect(await mudar(5)).toBe(LIMITE);
    const agora = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(agora + checkoutConfig.cartWrites.perCart.windowMs + 1);
    expect(await mudar(5)).toBeNull();
    expect(await quantidade(t)).toBe(5);
  });

  it("outro carrinho não é afetado; remover e ler continuam livres", async () => {
    const cheio = await carrinho(); await gastar();
    expect(await mudar(4)).toBe(LIMITE);
    for (let i = 0; i < porCarrinho() + 5; i++) await Cart.getCart(cheio);
    expect((await removeCartLineAction(ctx.off100)).error ?? null).toBeNull();
    expect(await quantidade(cheio)).toBeNull();
    await carrinho(); expect(await mudar(2)).toBeNull();
  });

  it("rajada ao mesmo tempo no mesmo carrinho: passam só as do limite", async () => {
    await carrinho();
    const r = await Promise.all(Array.from({ length: porCarrinho() + 10 }, () => adicionar()));
    expect(r.filter((e) => e === LIMITE)).toHaveLength(10);
  });

  it("cookie fora do formato que a loja emite divide um só limite (trocar o valor não zera)", async () => {
    const r: (string | null)[] = [];
    for (let i = 0; i <= porCarrinho(); i++) { h.token = `forjado-${i}`; r.push(await adicionar()); }
    expect(r.at(-1)).toBe(LIMITE);
  });
});

describe("R-236 — por IP confiável", () => {
  /** gasta o limite do IP em carrinhos novos, sem estourar o de nenhum */
  async function gastarIp(ip: () => string) {
    for (let i = 0; i < porIp(); i++) { if (i % 20 === 0) await carrinho(); h.ip = ip(); expect(await mudar((i % 2) + 1)).toBeNull(); }
  }

  it("mesmo IP em muitos carrinhos: recusa ao passar do limite, e a recusa não gasta o limite do carrinho", async () => {
    const mesmo = novoIp(); await gastarIp(() => mesmo);
    const t = await carrinho(); h.ip = mesmo;
    for (let i = 0; i < porCarrinho(); i++) expect(await mudar(2)).toBe(LIMITE);
    expect(await quantidade(t)).toBe(1);
    h.ip = novoIp(); await gastar();   // o carrinho segue com o limite inteiro
  });

  it("IPv6: endereços da mesma /64 contam juntos", async () => {
    let i = 0; await gastarIp(() => `2001:db8:aa:bb::${(++i).toString(16)}`);
    await carrinho(); h.ip = "2001:db8:aa:bb::ffff";
    expect(await mudar(2)).toBe(LIMITE);
  });

  it.each([["sem política de IP", null], ["sem IP utilizável no cabeçalho", "ip-indisponivel:x-real-ip"]] as const)("%s: vale só o limite do carrinho", async (_nome, ip) => {
    await gastarIp(() => ip as string);
    await carrinho(); h.ip = ip;
    expect(await mudar(2)).toBeNull();
  });
});

describe("R-236 — \"Comprar agora\" com contador próprio", () => {
  it("com as alterações do carrinho gastas, o botão ainda compra", async () => {
    const t = await carrinho(); await gastar();
    expect(await mudar(4)).toBe(LIMITE);
    expect(await comprarAgora(ctx.off100, 7)).toBeNull();
    expect(await quantidade(t)).toBe(7);
  });

  it("alterações de outras pessoas no mesmo IP não recusam o botão", async () => {
    const mesmo = novoIp();
    for (let i = 0; i < porIp(); i++) { if (i % 20 === 0) await carrinho(); h.ip = mesmo; expect(await mudar((i % 2) + 1)).toBeNull(); }
    const t = await carrinho(); h.ip = mesmo;
    expect(await mudar(2)).toBe(LIMITE);
    expect(await comprarAgora(ctx.off100, 3)).toBeNull();
    expect(await quantidade(t)).toBe(3);
  });

  it("o botão também tem limite: passou, mesma frase, sem abrir transação; e não gasta o das alterações", async () => {
    const t = await carrinho();
    for (let i = 0; i < porCarrinho(); i++) expect(await comprarAgora(ctx.off100, (i % 2) + 1)).toBeNull();
    const real = db.$transaction; const tx = vi.fn(); db.$transaction = tx as never;
    try { expect(await comprarAgora(ctx.off100, 7)).toBe(LIMITE); } finally { db.$transaction = real; }
    expect(tx).not.toHaveBeenCalled();
    expect(await quantidade(t)).not.toBe(7);
    await gastar();   // as alterações seguem com o limite inteiro
  });

  it("trocar de carrinho no mesmo IP não deixa o botão sem limite", async () => {
    const mesmo = novoIp();
    for (let i = 0; i < porIp(); i++) { if (i % 20 === 0) await carrinho(); h.ip = mesmo; expect(await comprarAgora(ctx.off100, 1)).toBeNull(); }
    await carrinho(); h.ip = mesmo;
    expect(await comprarAgora(ctx.off100, 2)).toBe(LIMITE);
    expect(await mudar(2)).toBeNull();
  });
});

describe("R-238 parte 1 — produto que saiu do carrinho", () => {
  it("removido em outra aba: a tela explica o que fazer", async () => {
    await carrinho(); expect((await removeCartLineAction(ctx.off100)).error ?? null).toBeNull();
    expect(await mudar(3)).toBe(SAIU);
  });

  async function produto() {
    const sku = `R238-${++ipN}`;
    const p = await db.product.create({ data: { sku, name: `Peça ${sku}`, slug: sku.toLowerCase(), status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
    const o = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
    await db.productImage.create({ data: { productId: p.id, url: `/uploads/${sku}.jpg`, isPrimary: true, sortOrder: 0 } });
    await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1000 });
    await recordMovement(admin, { productId: p.id, type: "in_", quantity: 50 });
    return { id: p.id, offerId: o.id };
  }
  /** muda o banco no meio da conferência (a leitura do preço espera) */
  async function noMeio(write: () => Promise<string | null>, mudanca: () => Promise<unknown>) {
    let pendente!: Promise<string | null>;
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE channel_prices IN ACCESS EXCLUSIVE MODE`;
      pendente = write();
      await new Promise((r) => setTimeout(r, 500));
      await mudanca();
    }, { timeout: 20_000, maxWait: 10_000 });
    return pendente;
  }

  it("removido no meio da conferência: o mesmo texto", async () => {
    const p = await produto(); const t = await carrinho(); await Cart.addItem(t, null, p.offerId, 2);
    expect(await noMeio(() => mudar(7, p.offerId), () => db.cartItem.deleteMany({ where: { offerId: p.offerId } }))).toBe(SAIU);
  });

  it("produto EXCLUÍDO no meio da conferência: segue no carrinho, então o texto é o de indisponível", async () => {
    const p = await produto(); const t = await carrinho(); await Cart.addItem(t, null, p.offerId, 2);
    expect(await noMeio(() => mudar(7, p.offerId), () => db.product.update({ where: { id: p.id }, data: { deletedAt: new Date() } }))).toBe("Este produto não está disponível na loja.");
    expect(await quantidade(t, p.offerId)).toBe(2);
  });
});
