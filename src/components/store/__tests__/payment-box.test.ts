/**
 * R-38 (3ª revisão) — o bloco de pagamento da página do pedido NUNCA oferece cobrança (formulário, QR do Pix, boleto) a um
 * pedido que já passou do pagamento: nem com a projeção neutra do legado ambíguo (`payment = null`), nem com o pagamento
 * estornado que ainda guarda QR/boleto antigos. O retry legítimo do pedido AGUARDANDO pagamento continua.
 * Renderização real do componente (react-dom/server); só as server actions são substituídas (não executam nada aqui).
 */
import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { createElement } = React;
// o Vitest transforma o .tsx do componente com JSX clássico (`React.createElement`): o mesmo React, global só neste teste
(globalThis as unknown as { React: typeof React }).React = React;

vi.mock("@/app/(storefront)/pedido/[id]/actions", () => ({ payOrderAction: vi.fn(), verifyPaymentAction: vi.fn() }));
const { PaymentBox } = await import("../payment-box");

type P = Parameters<typeof PaymentBox>[0]["payment"];
const pix = (status: string): P => ({ method: "pix", status, installments: 1, pixQrCode: "00020126-QR-ANTIGO", pixQrBase64: "aGVsbG8=", pixExpiresAt: null,
  boletoUrl: null, boletoBarcode: null, cardBrand: null, cardLast4: null, creationStatus: "created", attention: null });
const boleto = (status: string): P => ({ method: "boleto", status, installments: 1, pixQrCode: null, pixQrBase64: null, pixExpiresAt: null,
  boletoUrl: "https://exemplo.invalid/boleto-antigo", boletoBarcode: "23790000000000000", cardBrand: null, cardLast4: null, creationStatus: "created", attention: null });
const html = (status: string, payment: P, gatewayReady = true) => renderToStaticMarkup(createElement(PaymentBox,
  { orderId: "00000000-0000-4000-8000-000000000001", email: null, status, payment, gatewayReady, whatsappUrl: "https://wa.me/550000000000", totalCents: 10_000, preferred: null }));
const offersPayment = (h: string) => /<form|Pagar R\$|Forma de pagamento|QR Code do PIX|00020126|Abrir boleto|23790000/.test(h);

describe("PaymentBox — pagar só quando o pedido aguarda pagamento", () => {
  for (const status of ["paid", "preparing", "shipped", "delivered", "refunded"]) {
    it(`${status}: legado ambíguo (payment = null) com gateway pronto ⇒ estado neutro, SEM formulário`, () => {
      const h = html(status, null);
      expect(offersPayment(h), h).toBe(false);
      expect(h).toContain(status === "refunded" ? 'data-payment-state="refunded"' : 'data-payment-state="settled-unidentified"');
      if (status !== "refunded") expect(h).toMatch(/Não é preciso pagar nada agora/);
    });
    it(`${status}: pagamento estornado com QR do Pix e boleto antigos ⇒ nenhum QR/boleto/formulário`, () => {
      for (const p of [pix("refunded"), boleto("refunded"), pix("partially_refunded")]) {
        const h = html(status, p);
        expect(offersPayment(h), h).toBe(false);
      }
    });
    it(`${status}: pagamento aprovado identificado ⇒ situação verdadeira, sem cobrança`, () => {
      const h = html(status, pix("approved"));
      expect(offersPayment(h), h).toBe(false);
      expect(h).toMatch(status === "refunded" ? /foi estornado/ : /(Recebemos seu pagamento|Pagamento recebido)/);
    });
  }
  it("aguardando pagamento sem tentativa ⇒ formulário (primeira cobrança)", () => {
    expect(html("awaiting_payment", null)).toMatch(/<form[\s\S]*Pagar R\$/);
  });
  it("aguardando pagamento com tentativa recusada ⇒ formulário de nova tentativa (retry legítimo)", () => {
    const h = html("awaiting_payment", { ...pix("rejected")!, pixQrCode: null, pixQrBase64: null });
    expect(h).toMatch(/<form[\s\S]*Não foi possível concluir o pagamento[\s\S]*Pagar R\$/);
  });
  it("aguardando pagamento com Pix pendente ⇒ QR do Pix (sem formulário de nova cobrança)", () => {
    const h = html("awaiting_payment", pix("pending"));
    expect(h).toMatch(/QR Code do PIX/); expect(h).not.toMatch(/<form/);
  });
  it("aguardando pagamento sem gateway ⇒ orientação de contato, sem formulário", () => {
    expect(html("awaiting_payment", null, false)).toMatch(/ainda não está ativo/);
  });
});

/**
 * R-38 (4ª revisão) — evento de estorno/contestação ANTES da aprovação local (fora de ordem): o pedido continua aguardando
 * pagamento e o pagamento guarda o QR/boleto antigos. Instrumento só em estado PAGÁVEL; a nova tentativa legítima continua
 * (o servidor a permite: a tentativa estornada não é viva); sem gateway, orientação neutra — sem prometer separação/envio.
 */
const qrOrBoleto = (h: string) => /QR Code do PIX|00020126|Abrir boleto|23790000/.test(h);
describe("PaymentBox — aguardando pagamento com instrumento ENCERRADO (4ª revisão)", () => {
  for (const status of ["refunded", "chargeback"]) {
    for (const [name, p] of [["Pix", pix(status)], ["boleto", boleto(status)]] as const) {
      it(`${name} ${status}: nunca o QR/boleto antigo; nova tentativa pelo formulário, com aviso de que o anterior não vale`, () => {
        const h = html("awaiting_payment", p);
        expect(qrOrBoleto(h), h).toBe(false);
        expect(h).toMatch(/data-payment-state="instrument-closed"/);
        expect(h).toMatch(new RegExp(`<form[\\s\\S]*foi ${status === "chargeback" ? "contestado" : "estornado"} e não vale mais[\\s\\S]*Pagar R\\$`));
      });
      it(`${name} ${status} sem gateway: orientação neutra (fale conosco), sem QR/boleto/formulário e sem prometer separação`, () => {
        const h = html("awaiting_payment", p, false);
        expect(offersPayment(h), h).toBe(false);
        expect(h).toMatch(/data-payment-state="instrument-closed"[\s\S]*fale conosco/);
        expect(h).not.toMatch(/itens estão separados|preparar o envio/);
      });
    }
  }
  it("parcialmente estornado com o pedido aguardando: em conferência — sem QR/boleto, sem formulário, sem promessa", () => {
    for (const p of [pix("partially_refunded"), boleto("partially_refunded")]) {
      const h = html("awaiting_payment", p);
      expect(offersPayment(h), h).toBe(false);
      expect(h).toMatch(/data-payment-state="reviewing"[\s\S]*Não é preciso pagar nada agora/);
      expect(h).not.toMatch(/preparar o envio/);
    }
  });
  it("cancelado no gateway (Pix expirado): sem o QR antigo; nova tentativa legítima pelo formulário", () => {
    const h = html("awaiting_payment", pix("cancelled"));
    expect(qrOrBoleto(h), h).toBe(false);
    expect(h).toMatch(/<form[\s\S]*Pagar R\$/);
  });
  it("boleto pendente e Pix em análise continuam mostrando o instrumento (pagável)", () => {
    expect(html("awaiting_payment", boleto("pending"))).toMatch(/Abrir boleto/);
    expect(html("awaiting_payment", pix("in_analysis"))).toMatch(/QR Code do PIX/);
  });
});
