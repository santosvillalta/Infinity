/**
 * R-103, decisão do dono (11/10, F = opção 2): na DEVOLUÇÃO por arrependimento (a caminho ou depois de receber), o painel manda
 * estornar QUANDO O PRODUTO VOLTAR; no CANCELAMENTO (antes de postar, nada a voltar), continua "estornar logo". Sem pagamento
 * aprovado, nada a estornar.
 */
import { describe, expect, it } from "vitest";
import { WITHDRAW_IN_TRANSIT, withdrawalBadge, withdrawalHint } from "@config/after-sales";

describe("arrependimento — selo e aviso do painel por tipo", () => {
  it("devolução paga: \"estornar quando o produto voltar\" (selo e aviso), nunca \"estornar logo\"", () => {
    expect(withdrawalBadge("return", true)).toMatch(/estornar quando o produto voltar/);
    expect(withdrawalBadge("return", true)).not.toMatch(/estornar logo/);
    const h = withdrawalHint("return");
    expect(h).toMatch(/assim que o produto voltar à loja/);
    expect(h).toMatch(/inclusive o frete pago na compra/);
    expect(h).toMatch(/Nada é estornado automaticamente/);
    expect(h).not.toMatch(/sem demora|estornar logo/);
  });
  it("cancelamento pago (nada a voltar): continua \"estornar logo\"", () => {
    expect(withdrawalBadge("cancel", true)).toMatch(/estornar logo/);
    expect(withdrawalHint("cancel")).toMatch(/sem demora/);
  });
  it("revisão do delta (B-8): só o CANCELAMENTO diz \"estornar logo\" — qualquer outro tipo fica com a regra da devolução", () => {
    for (const t of ["exchange", "outro", ""]) {
      expect(withdrawalBadge(t, true), t).not.toMatch(/estornar logo/);
      expect(withdrawalHint(t), t).not.toMatch(/sem demora/);
    }
  });
  it("sem pagamento aprovado: o selo não fala em estornar", () => {
    for (const t of ["return", "cancel"]) expect(withdrawalBadge(t, false)).not.toMatch(/estornar/);
  });
  it("texto ao cliente da desistência a caminho: devolvido assim que o produto voltar; sem promessa de recusar a entrega", () => {
    expect(WITHDRAW_IN_TRANSIT.next).toMatch(/O valor integral é devolvido assim que o produto voltar à loja; a equipe confirma o estorno por e-mail\./);
    expect(WITHDRAW_IN_TRANSIT.next).not.toMatch(/recus/i);
  });
  it("\"Como fazer a devolução\": os 5 passos do dono, sem citar transportadora específica nem cobrar o frete de volta", () => {
    const steps = WITHDRAW_IN_TRANSIT.howTo.steps;
    expect(steps).toHaveLength(5);
    expect(steps[0]).toMatch(/Receba/);
    expect(steps[1]).toMatch(/e-mail/); expect(steps[1]).toMatch(/código de postagem pago pela loja/);
    expect(steps[2]).toMatch(/Embale/);
    expect(steps[3]).toMatch(/Poste/);
    expect(steps[4]).toMatch(/valor integral/);
    expect(steps.join(" ")).not.toMatch(/Correios/);
  });
});
