/**
 * Arq 51, PR 2 (R-221 — docs/03-funcionalidades/LINK_PARCEIRO.md §14). Banco `_test`, serviços reais; só o armazenamento de arquivos é trocado por
 * um em memória (a logo nunca vai para o disco do teste). Prova: textos e cor salvos pelo painel (com a recusa do ilegível e a "foto" de duas abas),
 * a rota de envio da logo com as defesas da foto de produto, o formulário e a logo sem apagar um ao outro, a aparência que chega à loja, e as
 * correções C-2 (carrinho sem valor não diz "igual") e C-3 (parceiro que aparece depois da revisão recusa o pedido) da r250-c.
 * Carrinho: 4 pacotes de R$ 49,75 = R$ 199,00 → parceiro (10%) = R$ 19,90 = cupom PCT10 (empate).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

const store = vi.hoisted(() => ({ puts: [] as { key: string; type: string }[], fail: false }));
vi.mock("@/modules/storage/storage.service", async (orig) => ({
  ...(await orig<typeof import("@/modules/storage/storage.service")>()),
  getFileStorage: () => ({ id: "memoria", put: async (key: string, _b: Buffer, type: string) => { if (store.fail) throw new Error("disco cheio"); store.puts.push({ key, type }); return { url: `/uploads/${key}`, key }; }, delete: async () => undefined }),
}));

import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import { upsertCoupon } from "./helpers/coupons";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import * as Cart from "@/modules/cart/cart.service";
import { CheckoutChangedError, getCheckoutReview, placeOrder, type CheckoutReview } from "@/modules/checkout/checkout.service";
import { encodePartnerCookie } from "@/modules/partners/partner-cookie";
import { resolvePartnerClick, type PartnerContext } from "@/modules/partners/partners.service";
import { createPartner, getPartnerForPanel, setPartnerLogo, updatePartner } from "@/modules/partners/partners-admin.service";
import { storedDisplay } from "@/modules/partners/partner-display";
import { handlePartnerLogoUpload, PARTNER_LOGO_RATE } from "@/lib/partner-logo-upload-route";
import { partnersConfig } from "@config/partners";
import { sanitizeImage } from "@/modules/quotes/image-sanitize";

const HOST = "loja.test", ZIP = "04567-000", SHIP = "internal_table:table";
const estoque: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000051e2", roles: ["estoque"], permissions: [...roles.estoque] };
const ALL_ON = { pos_topo: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on" };
const BASE = { name: "RGBTech", slug: "rgbtech", percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "", ...ALL_ON, logo_topo: "on" };
const RANGE = { from: new Date("2026-01-01"), to: new Date("2027-01-01") };
let partnerId = "";

const png = () => sharp({ create: { width: 72, height: 48, channels: 3, background: "#000000" } }).png().toBuffer();
function req(file: { body: Buffer; name: string; type: string } | null, opts: { origin?: string | null; length?: string } = {}) {
  const fd = new FormData();
  if (file) fd.append("file", new File([new Uint8Array(file.body)], file.name, { type: file.type }));
  const r = new Request(`http://${HOST}/api/painel/parceiros/${partnerId}/logo`, { method: "POST", body: fd });
  const h = new Headers(r.headers); h.set("host", HOST);
  if (opts.origin !== null) h.set("origin", opts.origin ?? `http://${HOST}`);
  h.set("content-length", opts.length ?? String((file?.body.length ?? 0) + 1024));
  return new Request(r.url, { method: "POST", headers: h, body: r.body, duplex: "half" } as RequestInit);
}
const send = async (file: Parameters<typeof req>[0], opts: Parameters<typeof req>[1] = {}, u: SessionUser = admin, id = partnerId) => {
  const r = await handlePartnerLogoUpload(req(file, opts), u, id);
  return { status: r.status, body: (await r.json()) as { ok?: boolean; error?: string } };
};
const display = async () => (await db.partner.findUniqueOrThrow({ where: { id: partnerId } })).display;
const audits = (action: string) => db.auditLog.count({ where: { entityType: "partner", entityId: partnerId, action } });
const view = () => getPartnerForPanel(admin, partnerId, RANGE);
const click = async () => (await resolvePartnerClick(encodePartnerCookie("rgbtech", 7).value))!;

beforeAll(async () => {
  await truncateAll(); await setupStore();
  partnerId = (await createPartner(admin, { ...BASE, isActive: true })).id;
  await upsertCoupon(admin, { code: "PCT10", type: "percent", value: 10, isActive: true } as never);
  await upsertCoupon(admin, { code: "PCT15", type: "percent", value: 15, isActive: true } as never);
}, 120_000);
beforeEach(() => { store.puts.length = 0; store.fail = false; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("editor: textos e cor salvos pelo painel", () => {
  it("salva textos, cor pronta e opções da logo; o histórico guarda o que mudou", async () => {
    const v = await view();
    await updatePartner(admin, partnerId, { ...BASE, text_topo: "Oi, cliente *{parceiro}*! {desconto} até {validade}", text_email: "Parceria {parceiro}", color: "verde", logoPlate: "escura" }, v.fingerprint);
    const d = storedDisplay(await display());
    expect(d.texts).toMatchObject({ topo: "Oi, cliente *{parceiro}*! {desconto} até {validade}", email: "Parceria {parceiro}", produto: null });
    expect(d.color).toEqual({ bg: "#0f7a4f", fg: "#ffffff" });
    expect(d.logoOptions).toEqual({ plate: "escura", show: { topo: true, cartoes: false, produto: false, carrinho: false, checkout: false } });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: partnerId, action: "partner.updated" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log.after)).toContain("Parceria {parceiro}");
  });
  it("cor livre ilegível e texto com HTML são recusados pelo SERVIDOR; nada muda", async () => {
    const before = await display(); const v = await view();
    await expect(updatePartner(admin, partnerId, { ...BASE, color: "livre", colorBg: "#777777", colorFg: "claro" }, v.fingerprint)).rejects.toMatchObject({ field: "colorBg" });
    await expect(updatePartner(admin, partnerId, { ...BASE, text_topo: "<img src=x onerror=alert(1)>" }, v.fingerprint)).rejects.toMatchObject({ field: "text_topo" });
    await expect(updatePartner(admin, partnerId, { ...BASE, text_email: "Desconto {desconto}" }, v.fingerprint)).rejects.toMatchObject({ field: "text_email" });
    expect(await display()).toEqual(before);
  });
  it("duas abas: texto mudado na outra aba → a segunda é recusada", async () => {
    const old = (await view()).fingerprint;
    await updatePartner(admin, partnerId, { ...BASE, text_produto: "Com {parceiro}: *{preco}*", color: "verde" }, old);
    await expect(updatePartner(admin, partnerId, { ...BASE, color: "padrao" }, old)).rejects.toMatchObject({ field: "version" });
  });
  it("a loja recebe a aparência (textos, cor) do clique; posição sem texto = o padrão", async () => {
    const p = await click();
    expect(p.look.texts.produto).toBe("Com {parceiro}: *{preco}*");
    expect(p.look.texts.carrinho).toMatch(/aplicado automaticamente/);
    expect(p.look.color).toEqual({ bg: "#0f7a4f", fg: "#ffffff" });
    expect(p.look.untilLabel).toMatch(/^\d{2}\/\d{2}$/);
  });
});

describe("logo: POST /api/painel/parceiros/[id]/logo (as defesas da foto de produto)", () => {
  it("outra origem (CSRF) → 403; sem coupons.write → 403; nada guardado", async () => {
    expect((await send({ body: await png(), name: "l.png", type: "image/png" }, { origin: "https://ataque.example" })).status).toBe(403);
    expect((await send({ body: await png(), name: "l.png", type: "image/png" }, { origin: null })).status).toBe(403);
    expect((await send({ body: await png(), name: "l.png", type: "image/png" }, {}, estoque)).status).toBe(403);
    expect(store.puts).toHaveLength(0);
  });
  it("tamanho declarado acima do teto → 413 antes de ler; parceiro que não existe → 404 sem arquivo órfão", async () => {
    expect((await send({ body: await png(), name: "l.png", type: "image/png" }, { length: String(partnersConfig.logoMaxBytes + 70 * 1024) })).status).toBe(413);
    expect((await send({ body: await png(), name: "l.png", type: "image/png" }, {}, admin, randomUUID())).status).toBe(404);
    expect((await send({ body: await png(), name: "l.png", type: "image/png" }, {}, admin, "../../etc")).status).toBe(404);
    expect(store.puts).toHaveLength(0);
  });
  it("SVG (mesmo com nome .png), HTML renomeado e arquivo vazio → 400, nada guardado, display igual", async () => {
    const before = await display();
    for (const f of [{ body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), name: "logo.svg", type: "image/svg+xml" },
      { body: Buffer.from('<svg onload="alert(1)"/>'), name: "logo.png", type: "image/png" }, { body: Buffer.from("<html><script>x</script></html>"), name: "l.png", type: "image/png" }]) {
      const r = await send(f);
      expect(r.status, f.name).toBe(400);
      expect(r.body.error).toMatch(/PNG, JPEG ou WebP/);
    }
    expect((await send(null)).status).toBe(400);
    expect(store.puts).toHaveLength(0);
    expect(await display()).toEqual(before);
  });
  it("r251 L-1: lado acima de 4.000 px → 400 pedindo para diminuir, nada guardado; 4.000 px exatos passa na regra do tamanho", async () => {
    const before = await display();
    const big = await sharp({ create: { width: 4001, height: 10, channels: 3, background: "#000000" } }).png().toBuffer();
    const r = await send({ body: big, name: "l.png", type: "image/png" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/4\.000 pixels.*Diminua a imagem/);
    expect(store.puts).toHaveLength(0);
    expect(await display()).toEqual(before);
    const limit = await sharp({ create: { width: 4000, height: 10, channels: 3, background: "#000000" } }).png().toBuffer();
    expect(sanitizeImage(limit, { maxSide: 4000 }).type).toBe("image/png");
    expect(sanitizeImage(big).type).toBe("image/png");   // as outras fotos do site: limite de sempre
  });
  it("PNG válido → guardado em partners/<id>/<uuid>.png, display.logo, histórico; a loja recebe a versão leve", async () => {
    const r = await send({ body: await png(), name: "rgb.png", type: "image/png" });
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(store.puts).toHaveLength(1);
    expect(store.puts[0].key).toMatch(new RegExp(`^partners/${partnerId}/[0-9a-f-]{36}\\.png$`));
    expect(store.puts[0].type).toBe("image/png");
    expect(storedDisplay(await display()).logo).toEqual({ url: `/uploads/${store.puts[0].key}` });
    expect(await audits("partner.logo.updated")).toBe(1);
    const p = await click();
    expect(p.look.logo).toMatchObject({ src: `/uploads/${store.puts[0].key}`, srcSet: `/fotos/v1/320/${store.puts[0].key} 320w`, plate: "escura" });
  });
  it("salvar o formulário depois NÃO apaga a logo; e a logo nova não apaga os textos", async () => {
    const logo = storedDisplay(await display()).logo;
    const v = await view();
    await updatePartner(admin, partnerId, { ...BASE, text_topo: "Bem-vindo {parceiro}", logoPlate: "clara", logo_produto: "on" }, v.fingerprint);
    const d = storedDisplay(await display());
    expect(d.logo).toEqual(logo);
    expect(d.logoOptions).toEqual({ plate: "clara", show: { topo: true, cartoes: false, produto: true, carrinho: false, checkout: false } });
    await send({ body: await png(), name: "nova.png", type: "image/png" });
    const d2 = storedDisplay(await display());
    expect(d2.logo?.url).not.toBe(logo?.url);
    expect(d2.texts.topo).toBe("Bem-vindo {parceiro}");
  });
  it("armazenamento fora do ar → 500 com frase simples, display igual, sem histórico novo", async () => {
    const before = await display(); const n = await audits("partner.logo.updated");
    store.fail = true;
    const r = await send({ body: await png(), name: "l.png", type: "image/png" });
    expect(r.status).toBe(500);
    expect(r.body.error).toMatch(/Tente de novo/);
    expect(await display()).toEqual(before);
    expect(await audits("partner.logo.updated")).toBe(n);
  });
  it("tirar a logo: volta o ícone; tirar de novo não grava nem audita (clique duplo)", async () => {
    await setPartnerLogo(admin, partnerId, null);
    expect(storedDisplay(await display()).logo).toBeNull();
    expect(await audits("partner.logo.removed")).toBe(1);
    await setPartnerLogo(admin, partnerId, null);
    expect(await audits("partner.logo.removed")).toBe(1);
    expect((await click()).look.logo).toBeNull();
    await expect(setPartnerLogo(estoque, partnerId, null)).rejects.toThrow();
  });
  it("limite por pessoa: o envio acima do teto em 10 min → 429, antes de ler o corpo", async () => {
    const quem: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000051e9" };
    let last = 0;
    for (let i = 0; i <= PARTNER_LOGO_RATE.max; i++) last = (await send(null, {}, quem)).status;
    expect(last).toBe(429);
  });
});

describe("r250-c C-2: carrinho sem valor não diz que os descontos são 'iguais'", () => {
  it("subtotal R$ 0,00 + cupom de 15% → frase neutra (nada a comparar); com valor, a comparação de sempre", async () => {
    const p = await click();
    const zero = await Cart.discountView({ typedCode: "PCT15", partner: p, subtotalCents: 0, customerId: null });
    expect(zero.couponProblem).not.toMatch(/igual/);
    expect(zero.couponProblem).toMatch(/fica guardado/);
    const cheio = await Cart.discountView({ typedCode: "PCT10", partner: p, subtotalCents: 19_900, customerId: null });
    expect(cheio.couponProblem).toMatch(/é igual ao do cupom PCT10/);
  });
});

describe("r250-c C-3: o parceiro que aparece DEPOIS da revisão recusa o pedido", () => {
  const finalize = (t: string, r: CheckoutReview, p: PartnerContext | null) => placeOrder(t, null, {
    name: "Cliente", email: `c3-${randomUUID()}@exemplo.com`, phone: "11999990000", shippingOptionId: SHIP, idempotencyKey: randomUUID(),
    address: { zip: ZIP, street: "Rua", number: "1", district: "Centro", city: "São Paulo", state: "SP" },
    // a tela de quem revisou SEM o link não manda `partnerDiscount` (checkout-flow.tsx só manda com parceiro)
    expected: { totalCents: r.totalCents!, shippingCents: r.shipping?.priceCents ?? 0, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })) } }, p);
  it("revisou com o cupom PCT10 sem o link; abriu o link em outra aba (empate: valeria o parceiro) → recusado, nada gravado", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 4); await Cart.applyCoupon(t, "PCT10", null);
    const r = await getCheckoutReview(t, null, ZIP, SHIP, null);
    expect(r.partner).toBeNull();
    const before = { orders: await db.order.count(), usos: await db.couponRedemption.count() };
    await expect(finalize(t, r, await click())).rejects.toBeInstanceOf(CheckoutChangedError);
    expect({ orders: await db.order.count(), usos: await db.couponRedemption.count() }).toEqual(before);
  });
  it("sem o link dos dois lados: o pedido sai como sempre", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 4); await Cart.applyCoupon(t, "PCT10", null);
    const r = await getCheckoutReview(t, null, ZIP, SHIP, null);
    const o = await db.order.findUniqueOrThrow({ where: { id: (await finalize(t, r, null)).orderId } });
    expect(o).toMatchObject({ couponCode: "PCT10", partnerId: null, totalCents: r.totalCents });
  });
});
