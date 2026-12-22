/**
 * Menu do painel em 8 grupos (docs/03-funcionalidades/UIUX_MENU_E_LINKS.md). Só a ORGANIZAÇÃO muda: as rotas, os itens e as
 * permissões são exatamente os de antes (o dono pediu 8 grupos com nomes simples; os nomes são uma proposta que ele aprova).
 * Os PRs que acrescentam um item (ex.: #69 "Segurança") podem acrescentar ao FIM de um grupo sem quebrar este teste.
 */
import { describe, expect, it } from "vitest";
import { adminNav, adminMenu, permissionForAdminPath, routePermissions, visibleNav } from "../admin-menu";
import { roles } from "../roles";

/** Os grupos, na ordem, e os itens de cada um (só os implementados) — a organização aprovada. */
const GRUPOS: [string, string[]][] = [
  ["Início", ["/admin", "/admin/atencao", "/admin/insights"]],
  ["Vendas", ["/admin/pedidos", "/admin/orcamentos", "/admin/analytics", "/admin/importacao"]],
  ["Clientes", ["/admin/atendimento", "/admin/pos-venda"]],
  ["Catálogo", ["/admin/produtos", "/admin/categorias", "/admin/precos", "/admin/promocoes", "/admin/estoque", "/admin/analytics/produtos", "/admin/busca"]],
  ["Entregas", ["/admin/operacao", "/admin/frete"]],
  ["Financeiro", ["/admin/financeiro", "/admin/custos", "/admin/canais"]],
  ["Loja e empresa", ["/admin/status", "/admin/empresa", "/admin/politicas", "/admin/integracoes", "/admin/trabalhos", "/admin/pacotes"]],
  ["Equipe e segurança", ["/admin/usuarios"]],
];

/** A permissão de CADA item, como era antes da reorganização (congelada: reorganizar não pode mudar quem vê o quê). */
const PERMISSAO_ANTES: Record<string, string | null> = {
  "/admin": null, "/admin/atencao": "finance.read", "/admin/operacao": "orders.read", "/admin/pedidos": "orders.read", "/admin/pos-venda": "orders.read",
  "/admin/atendimento": "support.read", "/admin/orcamentos": "quotes.write", "/admin/clientes": "customers.overview" /* R-223: era customers.read (escondida); hoje só Administração */, "/admin/produtos": "products.read",
  "/admin/categorias": "products.read", "/admin/precos": "products.write", "/admin/promocoes": "products.write", "/admin/estoque": "inventory.write",
  "/admin/frete": "settings.write", "/admin/financeiro": "finance.read", "/admin/custos": "costs.read", "/admin/insights": "finance.read", "/admin/busca": "finance.read",
  "/admin/analytics": "finance.read", "/admin/analytics/produtos": "finance.read", "/admin/canais": "finance.read", "/admin/importacao": "integrations.write",
  "/admin/integracoes": "integrations.write", "/admin/status": "settings.write", "/admin/empresa": "settings.write", "/admin/politicas": "settings.write",
  "/admin/usuarios": "users.write",
  // item NOVO depois da reorganização (Trabalhos — só o Administrador, D-1)
  "/admin/trabalhos": "portfolio.write",
  "/admin/perguntas": "product_feedback.moderate",
  "/admin/avaliacoes": "product_feedback.moderate",
  "/admin/pacotes": "settings.write",
};

describe("menu do painel — 8 grupos", () => {
  it("são 8 grupos, nesta ordem, e 'Equipe e segurança' fica por último", () => {
    expect(adminNav.map((g) => g.group)).toEqual(GRUPOS.map(([nome]) => nome));
    expect(adminNav).toHaveLength(8);
    expect(adminNav.at(-1)?.group).toBe("Equipe e segurança");
  });
  it.each(GRUPOS)("grupo %s: os itens previstos, na ordem (um item novo entra DEPOIS deles)", (nome, hrefs) => {
    const grupo = adminNav.find((g) => g.group === nome)!;
    const itens = grupo.items.filter((i) => i.implemented !== false).map((i) => i.href);
    expect(itens.slice(0, hrefs.length)).toEqual(hrefs);
  });
  it("nenhum item se perdeu nem se repetiu: cada destino de antes aparece UMA vez", () => {
    const todos = adminNav.flatMap((g) => g.items.map((i) => i.href));
    for (const href of Object.keys(PERMISSAO_ANTES)) expect(todos.filter((h) => h === href), href).toHaveLength(1);
    expect(new Set(todos).size).toBe(todos.length);   // nenhum destino em dois grupos
    expect(adminNav.flatMap((g) => g.items).filter((i) => i.implemented !== false).length).toBeGreaterThanOrEqual(26);
  });
  it("a permissão de cada item é a MESMA de antes (reorganizar não muda quem vê o quê)", () => {
    for (const i of adminMenu) if (i.href in PERMISSAO_ANTES) expect(i.permission, i.href).toBe(PERMISSAO_ANTES[i.href]);
  });
  it("o mapa de rotas (a 2ª barreira, do middleware) continua com TODAS as permissões de antes", () => {
    // a permissão EFETIVA da rota (a do prefixo mais longo, como o middleware): /admin/analytics/produtos herda a de /admin/analytics
    for (const [href, permissao] of Object.entries(PERMISSAO_ANTES)) if (permissao) { expect(permissionForAdminPath(href), href).toBe(permissao); expect(permissionForAdminPath(`${href}/algum-id`), `${href}/:id`).toBe(permissao); }
    const rotas = new Set(routePermissions.map((r) => r.href));
    for (const extra of ["/admin/marcas", "/admin/indicadores"]) expect(rotas.has(extra), `${extra} (fora do menu, mas protegida)`).toBe(true);
  });
  it("'Lista de clientes' (R-223) é só da Administração; sem nenhuma permissão sobra só a visão geral, sem grupo vazio", () => {
    const item = adminNav.flatMap((g) => g.items).find((i) => i.href === "/admin/clientes");
    expect(item?.implemented).not.toBe(false);
    expect(item?.permission).toBe("customers.overview");
    for (const papel of ["atendimento", "financeiro", "estoque"] as const) expect(roles[papel]).not.toContain("customers.overview");
    expect(visibleNav(() => false).flatMap((g) => g.items.map((i) => i.href))).toEqual(["/admin"]);
    expect(visibleNav(() => false).map((g) => g.group)).toEqual(["Início"]);
    expect(visibleNav(() => true).every((g) => g.items.length > 0)).toBe(true);
  });
  it("nome de grupo nunca é igual a nome de item (o mesmo menu não repete a palavra duas vezes)", () => {
    const itens = new Set(adminNav.flatMap((g) => g.items.map((i) => i.label.toLowerCase())));
    for (const g of adminNav) expect(itens.has(g.group.toLowerCase()), `grupo "${g.group}" repete um item`).toBe(false);
    expect(new Set(adminNav.map((g) => g.group.toLowerCase())).size).toBe(adminNav.length);
  });
  it("nenhum grupo tem mais de 8 itens (lista curta, fácil de ler)", () => {
    for (const g of adminNav) expect(g.items.length, g.group).toBeLessThanOrEqual(8);
  });
  it("papéis com poucas permissões enxergam só os grupos que cabem a eles (o estoque não vê Financeiro nem Entregas de frete)", () => {
    const estoque = new Set(["products.read", "inventory.write"]);
    const grupos = visibleNav((p) => estoque.has(p)).map((g) => g.group);
    expect(grupos).toEqual(["Início", "Catálogo"]);
    expect(visibleNav((p) => estoque.has(p)).flatMap((g) => g.items.map((i) => i.href))).toEqual(["/admin", "/admin/produtos", "/admin/categorias", "/admin/estoque"]);
  });
});
