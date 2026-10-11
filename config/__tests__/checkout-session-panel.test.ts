/**
 * R-90 (conferência do delta do PR #36, achado C): o painel do pedido mostra a orientação da sessão do Checkout Pro só pela
 * função `checkoutSessionAction` (que olha o status do PEDIDO) e o botão de consulta usa o MESMO nome que os rótulos citam.
 * Sem este teste, voltar a `L?.action` deixaria a suíte verde e a orientação "cancele e refaça" reapareceria em pedido pago.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("src/app/(admin)/admin/pedidos/[id]/page.tsx", "utf8");

describe("painel do pedido × orientação da sessão do Checkout Pro", () => {
  it("usa checkoutSessionAction com o status do pedido, nunca o texto do rótulo direto", () => {
    // revisão do PR #53 (MÉDIA-1): a linha também sabe se a sessão tem cobrança retida ou em disputa
    // conferência do delta (MÉDIA-A): também com exceção de pagamento aberta no pedido
    expect(page).toMatch(/checkoutSessionAction\(cs\.state, o\.status, sessionNeedsChargeAction\(cs\.chargeObservations, openExceptions\.length\)\)/);
    expect(page).not.toMatch(/L\?\.action/);
  });
  it("R-101 (b): com exceção de pagamento aberta, a tela não diz \"Nenhuma ação de pagamento disponível\" (a exceção diz o que fazer)", () => {
    const linha = page.split(/\r?\n/).find((l) => l.includes("Nenhuma ação de pagamento disponível"))!;
    expect(linha).toMatch(/openExceptions\.length === 0 &&/);
    // revisão do PR #53 (BAIXA-4): nem com cobrança retida ou em disputa no bloco do Checkout Pro
    expect(linha).toMatch(/!cpChargeAction &&/);
    expect(page).toMatch(/const cpChargeAction = cpSessions\.some\(\(cs\) => sessionNeedsChargeAction\(cs\.chargeObservations\)\)/);
  });
  it("revisão do PR #53: disputa aberta em cobrança ligada mostra a orientação (não só \"expedição bloqueada\")", () => {
    expect(page).toMatch(/ob\.disputeOpen && <span[^>]*>\{CHECKOUT_CHARGE_DISPUTE_ACTION\}<\/span>/);
  });
  it("o botão de consulta usa a constante compartilhada com os rótulos", () => {
    expect(page).toMatch(/\{VERIFY_SESSION_BUTTON\}<\/button>/);
  });
});
