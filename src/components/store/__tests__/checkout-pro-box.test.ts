/**
 * Checkout Pro — bloco de pagamento do cliente (renderização real, react-dom/server; server actions substituídas). Nunca oferece
 * "pagar de novo" com sessão incerta (criação não confirmada, prazo vencido, conferência pendente); o link só aparece quando o
 * servidor o entregou (sessão aberta, conferida, dentro do prazo, host aceito); voltar do Mercado Pago não confirma nada.
 */
import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

vi.mock("@/app/(storefront)/pedido/[id]/actions", () => ({ openCheckoutProAction: vi.fn(), verifyCheckoutProAction: vi.fn() }));
const { CheckoutProBox } = await import("../checkout-pro-box");

const URL_MP = "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1";
const html = (session: Parameters<typeof CheckoutProBox>[0]["session"], enabled = true, returned = false, chargeInProgress: "live" | "held" | null = null) => renderToStaticMarkup(createElement(CheckoutProBox,
  { orderId: "00000000-0000-4000-8000-000000000001", session, enabled, whatsappUrl: "https://wa.me/550000000000", totalCents: 12_345, returned, lastAttemptFailed: false, chargeInProgress }));
const term = new Date("2026-10-02T12:30:00Z");

describe("CheckoutProBox", () => {
  it("sem sessão e ligado: botão 'Pagar com Mercado Pago' com o valor do pedido; cartão e Pix; nada de dado de cartão na loja", () => {
    const h = html(null);
    expect(h).toMatch(/Pagar R\$\s?123,45 com Mercado Pago/);
    expect(h).toMatch(/cartão de crédito \(à vista ou parcelado\), cartão de débito, saldo do Mercado Pago ou Pix, conforme disponível/);
    expect(h).not.toMatch(/boleto/i);
    expect(h).not.toMatch(/name="(cardNumber|cvv|securityCode)"/);
  });
  it("sessão aberta com link entregue: 'Continuar no Mercado Pago' com o MESMO link; sem botão de nova sessão", () => {
    const h = html({ state: "open", checkoutUrl: URL_MP, termEndsAt: term });
    expect(h).toContain(`href="${URL_MP.replace(/&/g, "&amp;")}"`);
    expect(h).toMatch(/Continuar no Mercado Pago/);
    expect(h).not.toMatch(/Pagar R\$/);
  });
  for (const state of ["creating", "unknown", "term_elapsed", "env_mismatch", "open"]) {
    it(`sessão ${state} SEM link: "estamos confirmando", nunca pagar de novo; verificar e contato disponíveis`, () => {
      const h = html({ state, checkoutUrl: null, termEndsAt: term });
      expect(h).toMatch(/Estamos confirmando o pagamento/);
      expect(h).toMatch(/Não é preciso pagar de novo/);
      expect(h).not.toMatch(/Pagar R\$|Continuar no Mercado Pago/);
      expect(h).toMatch(/Verificar agora/);
      expect(h).toMatch(/fale conosco/);
    });
  }
  const sessoes = [null, { state: "open", checkoutUrl: null, termEndsAt: term }, { state: "open", checkoutUrl: URL_MP, termEndsAt: term }];
  it("R-89: cobrança VIVA em andamento (com ou sem sessão, mesmo que viesse um link): nada de 'Continuar' nem 'Pagar'; 'não pague de novo', 'Verificar agora' e contato", () => {
    for (const session of sessoes) {
      const h = html(session, true, false, "live");
      expect(h).toMatch(/Já existe um pagamento deste pedido em andamento no Mercado Pago/);
      expect(h).toMatch(/Se você já pagou, não pague de novo/);
      expect(h).toMatch(/ainda está com o código, pode pagar por ele/);
      expect(h).toMatch(/Verificar agora/);
      expect(h).toMatch(/fale conosco/);
      expect(h).not.toMatch(/Pagar R\$|Continuar no Mercado Pago|mercadopago\.com\.br/);
    }
  });
  it("R-89 (conferência do delta, N-2): voltando do Mercado Pago com cobrança RETIDA → sem o aviso \"a confirmação aparece aqui\"; só o texto da equipe", () => {
    const h = html({ state: "open", checkoutUrl: null, termEndsAt: term }, true, true, "held");
    expect(h).not.toMatch(/Você voltou do Mercado Pago|aparece aqui assim que chegar/);
    expect(h).toMatch(/nossa equipe precisa conferir/);
  });
  it("R-89: cobrança RETIDA pela conferência: 'a equipe precisa conferir; não pague de novo' + contato; sem 'Verificar agora' (só a equipe resolve) e sem link", () => {
    for (const session of sessoes) {
      const h = html(session, true, false, "held");
      expect(h).toMatch(/nossa equipe precisa conferir/);
      expect(h).toMatch(/Não pague de novo/);
      // baixos parte 3 (D-3 do #49): trava o texto aprovado ("Identificamos…") e recusa o antigo, que prometia contato
      expect(h).toMatch(/Identificamos um pagamento deste pedido/);
      expect(h).not.toMatch(/Recebemos um pagamento|vamos falar com você/);
      expect(h).toMatch(/fale conosco/);
      expect(h).not.toMatch(/Verificar agora|confirmação aparece aqui|Pagar R\$|Continuar no Mercado Pago|mercadopago\.com\.br/);
    }
  });
  it("desligado e sem sessão: mensagem neutra (sem pagamento online), sem botão", () => {
    const h = html(null, false);
    expect(h).toMatch(/ainda não está ativo/);
    expect(h).not.toMatch(/Pagar R\$/);
  });
  it("retorno do Mercado Pago: aviso neutro — nunca 'pagamento aprovado'", () => {
    const h = html({ state: "open", checkoutUrl: URL_MP, termEndsAt: term }, true, true);
    expect(h).toMatch(/Você voltou do Mercado Pago/);
    expect(h).not.toMatch(/aprovado/i);
  });
});
