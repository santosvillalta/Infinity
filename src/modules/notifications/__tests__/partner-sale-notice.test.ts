/**
 * R-221 (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §6): o aviso de venda pelo link de parceiro e a linha do desconto no e-mail do
 * pedido. Partes PURAS (sem banco). O aviso pode ir para alguém de FORA da loja (o e-mail do parceiro): nenhum dado do cliente, nem cidade.
 */
import { describe, expect, it } from "vitest";
import { env } from "@config/env";
import { buildBrand, withoutContacts } from "../email-layout";
import { partnerSaleNoticeEmail, type PartnerSaleView, OWNER_TEMPLATES } from "../owner-notices";
import { followUp, orderEmail } from "../notifications.service";

const SITE = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const brand = withoutContacts(buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" }, SITE));
const v: PartnerSaleView = { partnerName: "RGBTech", number: "1050", subtotalCents: 20_000, discountCents: 2_000, partnerDiscount: true, shippingCents: 2_500, totalCents: 20_500, itemCount: 2,
  adminUrl: `${SITE}/admin/pedidos/0f8fad5b-d9cb-469f-a165-70867728950e` };
const nbsp = (s: string) => s.replace(/ /g, " ");

describe("aviso de venda pelo link de parceiro", () => {
  it("é um template de aviso ao dono (fila com chave única: um por pedido)", () => {
    expect(OWNER_TEMPLATES).toContain("owner_partner_sale");
  });
  it("assunto, valores e a linha do desconto do parceiro", () => {
    const e = partnerSaleNoticeEmail(v, brand);
    expect(e.subject).toBe("Venda pelo link RGBTech: pedido nº 1050");
    const t = nbsp(e.text);
    for (const p of ["nº 1050 (2 itens)", "R$ 200,00", "Desconto parceiro RGBTech", "−R$ 20,00", "R$ 25,00", "Total pago", "R$ 205,00"]) expect(t, p).toContain(p);
  });
  it("com outro cupom no lugar, explica (a venda continua contando como do link)", () => {
    const t = partnerSaleNoticeEmail({ ...v, partnerDiscount: false }, brand).text;
    expect(t).toContain("outro cupom");
    expect(t).toContain("maior que o do parceiro");                       // dono, 20/12: vale o maior desconto
    expect(t).not.toContain("Desconto parceiro RGBTech");
  });
  it("r250 M-2: cupom de frete grátis no lugar → fala em frete grátis, sem afirmar um 'outro desconto' que não existe", () => {
    const t = partnerSaleNoticeEmail({ ...v, partnerDiscount: false, discountCents: 0, shippingCents: 0, totalCents: 20_000 }, brand).text;
    expect(t).toContain("frete grátis");
    expect(t).not.toContain("outro desconto");
  });
  it("sem nenhum dado do cliente; botão do painel só quando vai para o e-mail da loja", () => {
    const e = partnerSaleNoticeEmail(v, brand);
    expect(e.text).toMatch(/não leva nome, endereço, cidade nem contato/);
    expect(e.html).toContain("/admin/pedidos/");
    const fora = partnerSaleNoticeEmail({ ...v, adminUrl: null }, brand);
    expect(fora.html).not.toContain("/admin/");
    expect(fora.text).not.toContain("/admin/");
  });
});

describe("e-mail do pedido ao cliente: linha do desconto acima do total", () => {
  const order = { number: "1050", totalCents: 20_500, items: [{ nameSnapshot: "Placa P39", offerLabelSnapshot: null, quantity: 2 }], follow: followUp(SITE, "1050", { placedWithoutAccount: true, customer: { emailVerifiedAt: null } }) };
  const ch = { whatsappUrl: null, supportUrl: `${SITE}/institucional/contato` };
  it("com desconto do parceiro: Produtos, 'Desconto parceiro RGBTech −R$ 20,00', Frete e Total — a conta fecha à vista", () => {
    const t = nbsp(orderEmail("order_placed", { ...order, discount: { label: "Desconto parceiro RGBTech", cents: 2_000, subtotalCents: 20_000, shippingCents: 2_500 } }, ch, brand).text);
    const pos = ["Produtos: R$ 200,00", "Desconto parceiro RGBTech: −R$ 20,00", "Frete: R$ 25,00", "Total: R$ 205,00"].map((s) => t.indexOf(s));
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
  });
  it("com desconto e sem frete (retirada): sem a linha do frete", () => {
    const t = nbsp(orderEmail("order_placed", { ...order, totalCents: 18_000, discount: { label: "Desconto (cupom X)", cents: 2_000, subtotalCents: 20_000, shippingCents: 0 } }, ch, brand).text);
    expect(t).toContain("Desconto (cupom X): −R$ 20,00");
    expect(t).not.toContain("Frete:");
  });
  it("sem desconto: só o total (como antes)", () => {
    const t = orderEmail("order_placed", { ...order, discount: null }, ch, brand).text;
    expect(t).not.toContain("Desconto");
    expect(orderEmail("order_placed", order, ch, brand).text).not.toContain("Desconto");
  });
});
