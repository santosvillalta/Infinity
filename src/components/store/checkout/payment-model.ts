import type { PaymentChoice } from "@/modules/checkout/checkout-request";

/**
 * Etapa "Pagamento" do checkout — o que ela oferece (A-2 da homologação local). Com o Checkout Pro ligado, o pagamento
 * acontece na página do Mercado Pago depois de finalizar (cartão de crédito ou Pix): a etapa só INFORMA, sem escolha, e o
 * pedido segue sem meio escolhido — oferecer Pix/Boleto da cobrança direta aqui prometia algo que o fluxo não faz.
 * Sem Checkout Pro: cobrança direta (Pix/Boleto) quando o gateway está pronto; senão, pagamento combinado com a loja.
 */
export type PaymentStepMode = "checkout_pro" | "direct" | "manual";
export function paymentStepMode(o: { checkoutPro: boolean; gatewayReady: boolean }): PaymentStepMode {
  return o.checkoutPro ? "checkout_pro" : o.gatewayReady ? "direct" : "manual";
}
/** Escolha inicial: só a cobrança direta tem escolha (Pix por padrão). */
export function initialPaymentChoice(mode: PaymentStepMode): PaymentChoice | null {
  return mode === "direct" ? "pix" : null;
}
/** Meio enviado na finalização: no Checkout Pro nenhum (a escolha acontece no Mercado Pago). */
export function submittedPaymentChoice(mode: PaymentStepMode, choice: PaymentChoice | null): PaymentChoice | null {
  return mode === "checkout_pro" ? null : choice;
}
export function checkoutProStepText(maxInstallments: number) {
  return {
    title: "Mercado Pago",
    // decisão do dono (26/10/2026, R-50 / CP-07): Pix, cartão de crédito, cartão de débito e saldo do Mercado Pago. O pré-pago
    // que a página do MP mostrar fica retido (held_method): o aviso diz o que é aceito
    notice: "Aceitamos Pix, cartão de crédito, cartão de débito e saldo do Mercado Pago.",
    // "conforme disponível": o Pix no Checkout Pro ainda não foi homologado (R-06) — o texto não promete o que não foi provado
    detail: `Cartão de crédito (à vista ou em até ${maxInstallments}x), cartão de débito, saldo do Mercado Pago ou Pix, conforme disponível, na página segura do Mercado Pago.`,
    when: "Depois de finalizar, você vai para o Mercado Pago pelo botão “Pagar com Mercado Pago” na página do pedido.",
    review: "Mercado Pago (cartão de crédito ou débito, saldo ou Pix, conforme disponível) — após finalizar",
  };
}
