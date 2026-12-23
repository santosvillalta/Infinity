/**
 * Casca do painel — menu de 11 entradas e abas (PAINEL_MENU.md): desenha o componente de verdade em cada endereço e papel.
 * Uma linha por entrada (abre a primeira aba permitida), abas só na tela principal, nada essencial depende de hover.
 */
import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { visibleNav } from "../../../../config/admin-menu";
import { roles } from "../../../../config/roles";

const rota = { atual: "/admin" };
vi.mock("next/navigation", () => ({ usePathname: () => rota.atual, useRouter: () => ({ push: () => {} }) }));
const { AdminShell } = await import("../shell");
const fonte = readFileSync("src/components/admin/shell.tsx", "utf8");

function desenhar(pathname: string, papel: keyof typeof roles = "admin", badges = {}) {
  rota.atual = pathname;
  const p: readonly string[] = roles[papel];
  const props = { nav: visibleNav((x) => p.includes(x)), user: { name: "Pessoa de exemplo", roles: [papel] }, storeName: "Loja", signOut: null, badges };
  return renderToStaticMarkup(createElement(AdminShell, props as never, "conteudo" as ReactNode));
}
const bloco = (html: string, rotulo: string) => new RegExp(`<nav aria-label="${rotulo}"[\\s\\S]*?</nav>`).exec(html)?.[0] ?? "";
const enderecos = (trecho: string) => [...trecho.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
const ligacao = (trecho: string, href: string) => new RegExp(`<a [^>]*href="${href}"[^>]*>`).exec(trecho)?.[0] ?? "";

describe("menu do painel — entradas", () => {
  it("o administrador tem 11 linhas, cada uma abrindo a primeira aba, e a busca de telas", () => {
    const html = desenhar("/admin");
    expect(enderecos(bloco(html, "Seções do painel"))).toEqual(["/admin", "/admin/pedidos", "/admin/orcamentos", "/admin/atendimento", "/admin/produtos", "/admin/estoque", "/admin/promocoes", "/admin/clientes", "/admin/financeiro", "/admin/trabalhos", "/admin/empresa"]);
    expect(html).toContain('aria-label="Ir para uma tela"');
  });
  it("quem não pode ver a primeira aba entra pela primeira que pode", () => {
    expect(enderecos(bloco(desenhar("/admin", "financeiro"), "Seções do painel"))).toEqual(["/admin", "/admin/pedidos", "/admin/custos", "/admin/financeiro"]);
  });
  it("na primeira aba a entrada é a página atual; em outra aba dela continua marcada; só uma marcada", () => {
    expect(ligacao(bloco(desenhar("/admin/pedidos"), "Seções do painel"), "/admin/pedidos")).toContain('aria-current="page"');
    const menu = bloco(desenhar("/admin/pos-venda"), "Seções do painel");
    expect(ligacao(menu, "/admin/pedidos")).toContain('aria-current="true"');
    expect((menu.match(/aria-current=/g) ?? []).length).toBe(1);
  });
  it("o contador da entrada soma as abas, com o texto para leitor de tela", () => {
    const menu = bloco(desenhar("/admin", "admin", { "/admin/pos-venda": { count: 8, severity: "atencao", hint: "solicitações" }, "/admin/pedidos": { count: 2, severity: "acao", hint: "pedidos a separar" } }), "Seções do painel");
    expect(menu).toContain(">10<");
    expect(menu).toContain("2 pedidos a separar");
    expect(menu).toContain("8 solicitações");
  });
  it("recolhido, o nome continua para leitor de tela; os atalhos do celular são os mesmos", () => {
    expect(fonte).toMatch(/compact && "sr-only"/);
    for (const href of ["/admin", "/admin/pedidos", "/admin/atendimento", "/admin/produtos", "/admin/estoque"]) expect(fonte).toContain(`href: "${href}"`);
    expect(desenhar("/admin")).toContain('aria-label="Atalhos do painel"');
  });
});

describe("menu do painel — abas no alto", () => {
  it("na tela principal de uma aba aparecem as abas permitidas, com a atual marcada", () => {
    const abas = bloco(desenhar("/admin/operacao"), "Telas de Pedidos");
    expect(enderecos(abas)).toEqual(["/admin/pedidos", "/admin/operacao", "/admin/pos-venda"]);
    expect(ligacao(abas, "/admin/operacao")).toContain('aria-current="page"');
  });
  it("dentro de um item (um pedido, um produto) não há abas; entrada de uma tela só também não", () => {
    expect(desenhar("/admin/pedidos/123")).not.toContain('aria-label="Telas de');
    expect(desenhar("/admin/produtos/abc")).not.toContain('aria-label="Telas de');
    expect(desenhar("/admin/estoque")).not.toContain('aria-label="Telas de');
  });
  it("aba que o papel não pode abrir não existe (nem no menu, nem nas abas)", () => {
    const html = desenhar("/admin/produtos", "estoque");
    expect(enderecos(bloco(html, "Telas de Produtos"))).toEqual(["/admin/produtos", "/admin/categorias", "/admin/precos", "/admin/custos"]);
    for (const proibida of ["/admin/cupons", "/admin/parceiros", "/admin/financeiro", "/admin/clientes"]) expect(html, proibida).not.toContain(`href="${proibida}"`);
    expect(desenhar("/admin/promocoes", "estoque")).not.toContain('aria-label="Telas de');
  });
  it("as abas têm alvo de 44 px no celular e quebram a linha", () => {
    const abas = bloco(desenhar("/admin/financeiro"), "Telas de Relatórios");
    expect(abas).toContain("min-h-11");
    expect(abas).toContain("flex-wrap");
  });
});

const linha = (html: string, rotulo: string, href: string) => new RegExp(`<a [^>]*href="${href}"[^>]*>[\\s\\S]*?</a>`).exec(bloco(html, rotulo))?.[0] ?? "";

describe("menu do painel — entrada com uma só tela permitida mostra o nome dela (r260 B-1)", () => {
  it.each([
    ["financeiro", "/admin/custos", "Custos"],
    ["estoque", "/admin/promocoes", "Campanhas"],
    ["estoque", "/admin", "Início"],                   // r260 B-4: a exceção
    ["estoque", "/admin/produtos", "Produtos"],          // 4 abas: nome da entrada
    ["financeiro", "/admin/pedidos", "Pedidos"],
    ["admin", "/admin/promocoes", "Promoções"],
    ["admin", "/admin", "Início"],
  ] as const)("%s em %s: %s", (papel, href, nome) => {
    expect(linha(desenhar("/admin", papel), "Seções do painel", href)).toContain(`>${nome}</span>`);
  });
});

describe("menu do painel — \"Início\" tem o mesmo nome no menu e no celular (r260 B-4)", () => {
  it.each(["estoque", "atendimento"] as const)("%s", (papel) => {
    const html = desenhar("/admin", papel);
    expect(linha(html, "Seções do painel", "/admin")).toContain(">Início</span>");
    expect(linha(html, "Atalhos do painel", "/admin")).toContain("Início");
  });
});

describe("menu do painel — barra do celular e linha do menu contam igual (r260 B-2)", () => {
  const pedidos = (urgente: "acao" | "atencao") => ({
    "/admin/pedidos": { count: 1, severity: urgente, hint: "a verificar" },
    "/admin/operacao": { count: 8, severity: "atencao", hint: "a preparar" },
    "/admin/pos-venda": { count: 3, severity: "atencao", hint: "devoluções" },
  });
  it.each([["acao", "bg-ad-danger-bg"], ["atencao", "bg-ad-warning-bg"]] as const)("1 + 8 + 3 (%s): 12 nos dois lugares, na mesma cor", (urgente, cor) => {
    const html = desenhar("/admin", "admin", pedidos(urgente));
    for (const rotulo of ["Seções do painel", "Atalhos do painel"]) {
      const a = linha(html, rotulo, "/admin/pedidos");
      expect(a, rotulo).toContain(">12<");
      expect(a, rotulo).toContain(cor);
      for (const h of ["1 a verificar", "8 a preparar", "3 devoluções"]) expect(a, rotulo).toContain(h);
    }
  });
  it("o atalho Conversas é de uma tela (não da entrada Mensagens): conta o mesmo que a aba Conversas", () => {
    const html = desenhar("/admin", "admin", { "/admin/atendimento": { count: 5, severity: "atencao", hint: "conversas" }, "/admin/perguntas": { count: 2, severity: "atencao", hint: "perguntas" } });
    expect(linha(html, "Seções do painel", "/admin/atendimento")).toContain(">7<");
    expect(linha(html, "Atalhos do painel", "/admin/atendimento")).toContain(">5<");
  });
});
