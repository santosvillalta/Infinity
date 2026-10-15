/**
 * R-114 (resíduo 2 da conferência do PR #54; MÉDIA-1 e BAIXA-1 da revisão do PR #57): cancelar com cobrança RETIDA no Mercado
 * Pago não devolve esse dinheiro. As DUAS telas que cancelam o pedido não pago (o cartão "Cancelar" do pedido e o "Executar
 * cancelamento" do pós-venda, que chamam o mesmo `cancelOrderPayment`) usam a MESMA leitura (`chargeInProgress` === "held",
 * a regra do R-89) e o MESMO texto (`HELD_CHARGE_CANCEL`); sem retida, o texto de sempre. Ver BAIXOS_PARTE_3.md.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELD_CHARGE_CANCEL } from "../checkout-pro";
import { ADMIN_ACTIONS } from "../admin-actions";

const pedido = readFileSync("src/app/(admin)/admin/pedidos/[id]/page.tsx", "utf8");
const posVenda = readFileSync("src/app/(admin)/admin/pos-venda/[id]/page.tsx", "utf8");

describe("cancelar com cobrança retida — texto único", () => {
  it("o texto separa os casos: aprovada (devolver pelo painel do Mercado Pago; o e-mail promete o estorno), pendente (cancelar lá), disputa (conferir antes)", () => {
    expect(HELD_CHARGE_CANCEL.notice).toContain("Há uma cobrança retida deste pedido no Mercado Pago");
    expect(HELD_CHARGE_CANCEL.notice).toContain("cancelar não devolve esse dinheiro");
    expect(HELD_CHARGE_CANCEL.notice).toMatch(/Aprovada: o cliente pagou — devolva pelo painel do Mercado Pago/);
    expect(HELD_CHARGE_CANCEL.notice).toMatch(/e-mail de cancelamento/);
    expect(HELD_CHARGE_CANCEL.notice).toMatch(/Pendente: cancele-a no Mercado Pago/);
    expect(HELD_CHARGE_CANCEL.notice).toMatch(/Em disputa: confira antes de devolver/);
    expect(HELD_CHARGE_CANCEL.confirm).toContain("A cobrança retida no Mercado Pago NÃO é devolvida por aqui");
  });
});

describe("pedido no painel — cartão Cancelar", () => {
  it("com retida: o aviso e a confirmação do texto único; sem retida: os textos de sempre (as duas mensagens, por ramo)", () => {
    expect(pedido).toMatch(/\{money\.heldCharge \? <p[^>]*>[\s\S]*?\{HELD_CHARGE_CANCEL\.notice\}[\s\S]*?: <p[^>]*>[\s\S]*?não envolve devolver dinheiro\.<\/p>\}/);
    expect(pedido).toMatch(/message=\{money\.heldCharge \? `Cancelar este pedido\? A reserva de estoque será liberada\. \$\{HELD_CHARGE_CANCEL\.confirm\}` : "Cancelar este pedido\? A reserva de estoque será liberada\."\}/);
  });
});

describe("pós-venda — Executar cancelamento (MÉDIA-1 da revisão do #57)", () => {
  it("lê a retida pela mesma função do R-89, só no pedido não pago", () => {
    expect(posVenda).toMatch(/const heldCharge = o\.status === "awaiting_payment" && \(await chargeInProgress\(o\.id\)\) === "held";/);
  });
  it("com retida: aviso do texto único e sem \"Não envolve dinheiro\"; sem retida: os textos de sempre", () => {
    expect(posVenda).toMatch(/warning=\{heldCharge \? HELD_CHARGE_CANCEL\.notice : undefined\}/);
    // revisão do PR #59 (M3): a descrição vem da fonte única (pede o fim do link — sem garantia), não "cancela a cobrança"
    expect(posVenda).toMatch(/description=\{heldCharge \? CANCEL_UNPAID_SUMMARY : `\$\{CANCEL_UNPAID_SUMMARY\} Não envolve dinheiro\.`\}/);
    expect(posVenda).toMatch(/\{heldCharge \? `Pedido ainda não pago: cancelar é uma ação da operação\. \$\{HELD_CHARGE_CANCEL\.notice\}` : "Pedido ainda não pago: cancelar é uma ação da operação \(não envolve dinheiro\)\."\}/);
  });
});

describe("pós-venda — o painel de impacto do \"Executar cancelamento\" (achado na captura da revisão do #57)", () => {
  it("\"No financeiro\" não diz mais só \"Nenhum: o pedido não foi pago\": avisa que a cobrança retida (se houver) não é devolvida por este botão", () => {
    const money = ADMIN_ACTIONS["cancellation.execute"].money;
    expect(money).not.toBe("Nenhum: o pedido não foi pago.");
    expect(money).toMatch(/retida no Mercado Pago/);
    expect(money).toMatch(/não é devolvida por este botão/);
  });
});
