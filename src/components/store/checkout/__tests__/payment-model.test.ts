import { describe, expect, it } from "vitest";
import { checkoutProStepText, initialPaymentChoice, paymentStepMode, submittedPaymentChoice } from "../payment-model";

describe("A-2 — etapa de pagamento com o Checkout Pro", () => {
  it("Checkout Pro ligado: sem escolha de Pix/Boleto (mesmo com a cobrança direta pronta) e nada enviado como meio", () => {
    const mode = paymentStepMode({ checkoutPro: true, gatewayReady: true });
    expect(mode).toBe("checkout_pro");
    expect(initialPaymentChoice(mode)).toBeNull();
    expect(submittedPaymentChoice(mode, "boleto")).toBeNull();
    const t = checkoutProStepText(12);
    expect(`${t.title} ${t.detail} ${t.when} ${t.review}`).not.toMatch(/boleto/i);
    expect(t.detail).toMatch(/12x/);
    expect(t.detail).toMatch(/ou Pix, conforme disponível/);             // Pix ainda não homologado: sem promessa
    expect(t.review).toMatch(/ou Pix, conforme disponível/);
  });
  it("decisão do dono (26/10/2026, R-50): a etapa avisa os meios aceitos (CP-07: Pix, crédito, débito e saldo; pré-pago fica retido)", () => {
    expect(checkoutProStepText(12).notice).toBe("Aceitamos Pix, cartão de crédito, cartão de débito e saldo do Mercado Pago.");
  });
  it("Checkout Pro desligado: o fluxo atual não muda (Pix padrão com gateway; combinado sem gateway)", () => {
    expect(paymentStepMode({ checkoutPro: false, gatewayReady: true })).toBe("direct");
    expect(initialPaymentChoice("direct")).toBe("pix");
    expect(submittedPaymentChoice("direct", "boleto")).toBe("boleto");
    expect(paymentStepMode({ checkoutPro: false, gatewayReady: false })).toBe("manual");
    expect(initialPaymentChoice("manual")).toBeNull();
  });
});
