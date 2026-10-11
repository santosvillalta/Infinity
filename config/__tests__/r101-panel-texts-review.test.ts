/**
 * Revisão independente do PR #53 (R-101, SHA `b6a7068`): os textos do painel que falam de dinheiro dizem a verdade em todos
 * os casos.
 * - MÉDIA-1: pedido pago não lê "não exige ação" quando a sessão tem cobrança retida, disputa ou conta/ambiente divergente.
 * - MÉDIA-2: a cobrança retida não oferece um "aceitar" que não existe.
 * - BAIXA-3: o pagamento tardio aparece como exceção OU como cobrança retida.
 * - BAIXA-5: a exceção do pedido cancelado não sugere outro caminho de estorno.
 */
import { describe, expect, it } from "vitest";
import { CHECKOUT_CHARGE_DISPUTE_ACTION, CHECKOUT_CHARGE_VERDICT_LABEL, CHECKOUT_SESSION_STATE_LABEL, checkoutSessionAction, sessionNeedsChargeAction } from "@config/checkout-pro";
import { PAYMENT_EXCEPTION_LABEL } from "@config/payments";

const PAGO = ["paid", "preparing", "shipped", "delivered"];
const VIVA = ["creating", "open", "term_elapsed", "unknown"];   // sessões que ainda podem receber pagamento (sem env_mismatch)

describe("MÉDIA-1 — pedido pago só lê \"não exige ação\" quando não há o que fazer", () => {
  it("sem cobrança pendente: \"Pedido já pago: esta sessão não exige ação.\" (a sessão que pagou não é \"antiga\")", () => {
    for (const st of VIVA) for (const os of PAGO) {
      expect(checkoutSessionAction(st, os), `${st}/${os}`).toBe("Pedido já pago: esta sessão não exige ação.");
      expect(checkoutSessionAction(st, os, false), `${st}/${os}`).toBe("Pedido já pago: esta sessão não exige ação.");
    }
  });
  it("com cobrança retida ou em disputa na sessão: manda seguir a orientação de cada cobrança e acompanhar a disputa no Mercado Pago", () => {
    for (const st of VIVA) for (const os of PAGO) {
      const a = checkoutSessionAction(st, os, true)!;
      expect(a, `${st}/${os}`).not.toMatch(/não exige ação/);
      expect(a, `${st}/${os}`).toMatch(/siga a orientação de cada uma abaixo/);
      expect(a, `${st}/${os}`).toMatch(/aviso de exceção/);                                  // conferência do delta (MÉDIA-A)
      expect(a, `${st}/${os}`).toMatch(/disputa/i);
      expect(a, `${st}/${os}`).not.toMatch(/cancele|refaça|pedido novo/i);
    }
  });
  it("conta/ambiente divergente: manda revisar a configuração e o painel do Mercado Pago, com ou sem cobrança pendente; nunca cancelar/refazer", () => {
    for (const os of PAGO) for (const pend of [false, true]) {
      const a = checkoutSessionAction("env_mismatch", os, pend)!;
      expect(a, os).toMatch(/[Rr]evise a configuração e o painel do Mercado Pago/);
      expect(a, os).not.toMatch(/não exige ação/);
      expect(a, os).not.toMatch(/cancele|refaça|pedido novo/i);
    }
  });
  it("cobrança pendente = alguma RETIDA (qualquer veredito que não seja \"ligada\") ou com disputa aberta", () => {
    expect(sessionNeedsChargeAction([])).toBe(false);
    expect(sessionNeedsChargeAction([{ verdict: "linked", disputeOpen: false }])).toBe(false);
    expect(sessionNeedsChargeAction([{ verdict: "linked", disputeOpen: true }])).toBe(true);
    for (const v of Object.keys(CHECKOUT_CHARGE_VERDICT_LABEL).filter((k) => k !== "linked")) {
      expect(sessionNeedsChargeAction([{ verdict: "linked", disputeOpen: false }, { verdict: v, disputeOpen: false }]), v).toBe(true);
    }
    // conferência do delta (MÉDIA-A): exceção de pagamento ABERTA no pedido (2ª aprovação, pago sem estoque) também é pendência
    expect(sessionNeedsChargeAction([{ verdict: "linked", disputeOpen: false }], 1)).toBe(true);
    expect(sessionNeedsChargeAction([{ verdict: "linked", disputeOpen: false }], 0)).toBe(false);
  });
  it("disputa em cobrança ligada ao pedido tem orientação (acompanhar e responder no Mercado Pago, no prazo); não manda estornar aqui", () => {
    expect(CHECKOUT_CHARGE_DISPUTE_ACTION).toMatch(/painel do Mercado Pago/);
    expect(CHECKOUT_CHARGE_DISPUTE_ACTION).toMatch(/prazo/);
    expect(CHECKOUT_CHARGE_DISPUTE_ACTION).not.toMatch(/estorne|cancele/i);
    expect(CHECKOUT_CHARGE_DISPUTE_ACTION).toMatch(/não devolva duas vezes/);             // conferência do delta (BAIXA-C)
  });
});

describe("MÉDIA-2 — cobrança retida por valor ou meio: sem \"aceitar\"", () => {
  it("diz que a cobrança não paga o pedido, que não há como aceitá-la e o que acontece sem a devolução", () => {
    for (const v of ["held_amount", "held_method"] as const) {
      const a = CHECKOUT_CHARGE_VERDICT_LABEL[v]!.action!;
      expect(a.replace("não há como aceitá-la aqui", ""), v).not.toMatch(/aceit/i);          // conferência do delta (BAIXA-F): nenhum outro "aceitar"
      expect(a, v).toMatch(/não paga o pedido/);
      expect(a, v).toMatch(/não há como aceitá-la aqui/);
      expect(a, v).toMatch(/devolva por lá/);
      expect(a, v).toMatch(/se estiver aprovada, devolva por lá — sem a devolução, o dinheiro fica retido/);   // BAIXA-B: só a aprovada tem dinheiro
      expect(a, v).toMatch(/não existe registro manual de pagamento/);
      // conferência do delta 8e9ca2c (BAIXA-1): retida pendente ou em análise também tem orientação; nada de "Pago com…"
      expect(a, v).toMatch(/Se estiver pendente ou em análise, confira de novo depois com “Verificar no Mercado Pago”/);
      expect(a, v).not.toMatch(/^Pago com/);
    }
  });
});

describe("conferência do delta 8e9ca2c — BAIXA-5 e BAIXA-6", () => {
  it("BAIXA-5: pedido pago com conta/ambiente divergente manda seguir cada cobrança E cada aviso de exceção", () => {
    for (const pend of [false, true]) expect(checkoutSessionAction("env_mismatch", "paid", pend)).toMatch(/siga a orientação de cada cobrança e de cada aviso abaixo/);
  });
  it("BAIXA-6: pago sem estoque diz ONDE estornar (painel do Mercado Pago) e como encerrar", () => {
    const a = PAYMENT_EXCEPTION_LABEL.paid_without_stock.action;
    expect(a).toMatch(/pelo painel do Mercado Pago/);
    expect(a).toMatch(/Verificar devolução no Mercado Pago/);
    expect(a).toMatch(/Estorno parcial ou ciência registrada NÃO liberam o envio/);
  });
});

describe("BAIXA-3 — pagamento tardio em pedido cancelado aparece como exceção OU como cobrança retida", () => {
  it("linha da sessão do pedido cancelado e rótulo do prazo vencido (R-90)", () => {
    for (const st of [...VIVA, "env_mismatch"]) {
      expect(checkoutSessionAction(st, "cancelled"), st).toMatch(/aparece neste pedido \(como exceção ou como cobrança retida\), com o dinheiro preservado/);
    }
    expect(CHECKOUT_SESSION_STATE_LABEL.term_elapsed.action).toMatch(/aparece neste pedido \(como exceção ou como cobrança retida\), com o dinheiro preservado/);
  });
});

describe("BAIXA-5 — exceção do pedido cancelado", () => {
  it("devolver pelo painel do Mercado Pago (a Infinity não estorna pagamento de pedido cancelado); sem sugerir outro caminho", () => {
    const a = PAYMENT_EXCEPTION_LABEL.paid_on_cancelled_order.action;
    expect(a).toMatch(/pelo painel do Mercado Pago \(a Infinity não estorna pagamento de pedido cancelado\)/);
    expect(a).not.toMatch(/no Checkout Pro, só/);
    expect(a).toMatch(/Verificar devolução no Mercado Pago/);
    expect(a).toMatch(/só encerra com o valor devolvido/);
  });
});
