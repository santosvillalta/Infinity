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
  it("não prometem guardar o digitado nem dizem 'já foi avisado' (parte B / garantia que não existe)", () => {
    expect(all).not.toMatch(/12 horas|guardado neste computador|Já foi avisado|já foi avisado/);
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
