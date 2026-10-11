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
    expect(page).toMatch(/checkoutSessionAction\(cs\.state, o\.status\)/);
    expect(page).not.toMatch(/L\?\.action/);
  });
  it("R-101 (b): com exceção de pagamento aberta, a tela não diz \"Nenhuma ação de pagamento disponível\" (a exceção diz o que fazer)", () => {
    const linha = page.split(/\r?\n/).find((l) => l.includes("Nenhuma ação de pagamento disponível"))!;
    expect(linha).toMatch(/openExceptions\.length === 0 &&/);
  });
  it("o botão de consulta usa a constante compartilhada com os rótulos", () => {
    expect(page).toMatch(/\{VERIFY_SESSION_BUTTON\}<\/button>/);
  });
});
