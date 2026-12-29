/**
 * R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md): regras puras das telas de erro — qual texto vale para qual endereço.
 * Escritos ANTES do código (o módulo ainda não existia).
 */
import { describe, expect, it } from "vitest";
import { adminSectionFor, isAdminPath, isPurchasePath, ERROR_TEXT } from "../error-screen";

describe("isAdminPath", () => {
  it.each([["/admin", true], ["/admin/produtos/123", true], ["/administrador", false], ["/", false], ["/c/pixels", false], ["", false]])("%s → %s", (p, ok) => expect(isAdminPath(p)).toBe(ok));
});

describe("isPurchasePath — só compra e pagamento", () => {
  it.each([["/checkout", true], ["/checkout/pagamento", true], ["/pedido/abc123", true], ["/pedido", true], ["/carrinho", false], ["/c/pixels", false], ["/meus-pedidos", false], ["/", false], ["/checkoutx", false], ["/pedidos-antigos", false]])("%s → %s", (p, ok) => expect(isPurchasePath(p)).toBe(ok));
});

describe("adminSectionFor — 'Voltar para …'", () => {
  it("rota dentro de uma seção → o nome e o endereço da seção", () => {
    expect(adminSectionFor("/admin/produtos/abc")).toEqual({ label: "Produtos", href: "/admin/produtos" });
    expect(adminSectionFor("/admin/pedidos")).toMatchObject({ href: "/admin/pedidos" });
  });
  it("escolhe a seção mais específica", () => {
    expect(adminSectionFor("/admin/categorias/x")).toMatchObject({ href: "/admin/categorias" });
  });
  it("a visão geral (/admin) e rotas desconhecidas não têm seção", () => {
    expect(adminSectionFor("/admin")).toBeNull();
    expect(adminSectionFor("/admin/dev-forcar-erro")).toBeNull();
    expect(adminSectionFor("/")).toBeNull();
  });
  it("não confunde prefixo parcial (/admin/produtosx)", () => {
    expect(adminSectionFor("/admin/produtosx")).toBeNull();
  });
});

describe("textos", () => {
  const all = JSON.stringify(ERROR_TEXT);
  it("nenhum texto diz 'já foi avisado' (garantia que não existe)", () => {
    expect(all).not.toMatch(/Já foi avisado|já foi avisado/);
  });
  it("só a tela do PAINEL (que tem o rascunho local, parte B) promete guardar o digitado por 12 horas; loja e último recurso nunca", () => {
    expect(JSON.stringify(ERROR_TEXT.admin)).toMatch(/guardado neste computador por 12 horas/);
    expect(JSON.stringify(ERROR_TEXT.store) + JSON.stringify(ERROR_TEXT.global)).not.toMatch(/12 horas|guardado neste computador/);
  });
  it("não têm termo técnico", () => {
    expect(all).not.toMatch(/Error|Exception|stack|500|digest|undefined|null/i);
  });
  it("a página de compra manda não pagar de novo e NÃO diz que o carrinho continua guardado", () => {
    expect(ERROR_TEXT.store.purchase.body).toMatch(/não pague de novo/);
    expect(ERROR_TEXT.store.purchase.body).not.toMatch(/carrinho/i);
    expect(ERROR_TEXT.store.default.body).toMatch(/carrinho continua guardado neste aparelho/);
  });
});

// ------------------------------------------------------------- acertos da r278 (#276)
describe("r278 BAIXA 1 — a conta do cliente também é tela de pedido e pagamento", () => {
  it.each([["/minha-conta/pedidos", true], ["/minha-conta/pedidos/1042", true], ["/minha-conta/pedidosx", false], ["/minha-conta/dados", false], ["/minha-conta", false], ["/minha-conta/suporte", false]])("%s → %s", (p, ok) => expect(isPurchasePath(p)).toBe(ok));
});
describe("r278 BAIXA 2 — última tela (texto aprovado pelo dono em 29/12, segundo a coordenação) lembra de não pagar de novo", () => {
  it("a frase", () => {
    expect(ERROR_TEXT.global.body).toBe("A loja não conseguiu carregar agora. Tente de novo em instantes. Se você acabou de pagar, não pague de novo.");
  });
});
