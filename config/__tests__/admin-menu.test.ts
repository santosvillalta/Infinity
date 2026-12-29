/**
 * Menu do painel em 11 entradas com abas (docs/03-funcionalidades/PAINEL_MENU.md). Pedido do dono (22/12): o painel tinha itens demais
 * e ele se perdia. Só a ORGANIZAÇÃO e os NOMES mudam: os endereços, as permissões e o que cada papel vê são exatamente os de antes.
 * Cada grupo é uma linha do menu; os itens do grupo são as abas, na ordem.
 */
import { describe, expect, it } from "vitest";
import { adminNav, adminMenu, permissionForAdminPath, routePermissions, visibleNav } from "../admin-menu";
import { roles } from "../roles";

/** As entradas, na ordem, e as abas de cada uma (endereço → nome na aba) — o desenho aprovado. */
const ENTRADAS: [string, [string, string][]][] = [
  ["Início", [["/admin", "Visão geral"], ["/admin/atencao", "Centro de atenção"]]],
  ["Pedidos", [["/admin/pedidos", "Todos os pedidos"], ["/admin/operacao", "Despachar hoje"], ["/admin/pos-venda", "Cancelamentos e devoluções"]]],
  ["Orçamentos", [["/admin/orcamentos", "Orçamentos"], ["/admin/carrinhos", "Carrinho para cliente"]]],
  ["Mensagens", [["/admin/atendimento", "Conversas"], ["/admin/perguntas", "Perguntas"], ["/admin/avaliacoes", "Avaliações"]]],
  ["Produtos", [["/admin/produtos", "Produtos"], ["/admin/categorias", "Categorias e marcas"], ["/admin/precos", "Preços"], ["/admin/custos", "Custos"]]],
  ["Estoque", [["/admin/estoque", "Estoque"]]],
  ["Promoções", [["/admin/promocoes", "Campanhas"], ["/admin/cupons", "Cupons"], ["/admin/parceiros", "Parceiros"]]],
  ["Clientes", [["/admin/clientes", "Lista de clientes"], ["/admin/privacidade", "Privacidade (LGPD)"]]],
  ["Relatórios", [["/admin/financeiro", "Faturamento e lucro"], ["/admin/canais", "Por canal"], ["/admin/analytics", "Funil de compra"], ["/admin/analytics/produtos", "Comparar produtos"], ["/admin/busca", "Buscas na loja"], ["/admin/insights", "Insights"]]],
  ["Páginas do site", [["/admin/trabalhos", "Projetos"], ["/admin/pacotes", "Pacotes de manutenção"], ["/admin/politicas", "Políticas"], ["/admin/guias", "Guias"]]],
  ["Configurações", [["/admin/empresa", "Dados da empresa"], ["/admin/frete", "Frete"], ["/admin/usuarios", "Usuários e acessos"], ["/admin/integracoes", "Integrações"], ["/admin/importacao", "Importar vendas do ML"], ["/admin/status", "Status da loja"]]],
];

/** A permissão de CADA tela, como era antes (congelada: reorganizar não pode mudar quem vê o quê). */
const PERMISSAO_ANTES: Record<string, string | null> = {
  "/admin": null, "/admin/atencao": "finance.read", "/admin/operacao": "orders.read", "/admin/pedidos": "orders.read", "/admin/pos-venda": "orders.read",
  "/admin/atendimento": "support.read", "/admin/orcamentos": "quotes.write", "/admin/clientes": "customers.overview", "/admin/produtos": "products.read",
  "/admin/categorias": "products.read", "/admin/precos": "products.write", "/admin/promocoes": "products.write", "/admin/estoque": "inventory.write",
  "/admin/frete": "settings.write", "/admin/financeiro": "finance.read", "/admin/custos": "costs.read", "/admin/insights": "finance.read", "/admin/busca": "finance.read",
  "/admin/analytics": "finance.read", "/admin/analytics/produtos": "finance.read", "/admin/canais": "finance.read", "/admin/importacao": "integrations.write",
  "/admin/integracoes": "integrations.write", "/admin/status": "settings.write", "/admin/empresa": "settings.write", "/admin/politicas": "settings.write", "/admin/guias": "settings.write",
  "/admin/usuarios": "users.write", "/admin/trabalhos": "portfolio.write", "/admin/perguntas": "product_feedback.moderate",
  "/admin/avaliacoes": "product_feedback.moderate", "/admin/pacotes": "settings.write", "/admin/cupons": "coupons.write",
  "/admin/parceiros": "coupons.write", "/admin/privacidade": "privacy.manage",
  "/admin/carrinhos": "shared_carts.write",   // tela nova (R-232), só Administrador
};

/** As telas que cada papel via no menu ANTES (anotadas com o código da `main` antes da mudança). */
const TELAS_POR_PAPEL_ANTES: Record<string, string[]> = {
  admin: ["/admin", "/admin/analytics", "/admin/analytics/produtos", "/admin/atencao", "/admin/atendimento", "/admin/avaliacoes", "/admin/busca", "/admin/canais", "/admin/carrinhos", "/admin/categorias", "/admin/clientes", "/admin/cupons", "/admin/custos", "/admin/empresa", "/admin/estoque", "/admin/financeiro", "/admin/frete", "/admin/guias", "/admin/importacao", "/admin/insights", "/admin/integracoes", "/admin/operacao", "/admin/orcamentos", "/admin/pacotes", "/admin/parceiros", "/admin/pedidos", "/admin/perguntas", "/admin/politicas", "/admin/pos-venda", "/admin/precos", "/admin/privacidade", "/admin/produtos", "/admin/promocoes", "/admin/status", "/admin/trabalhos", "/admin/usuarios"],
  financeiro: ["/admin", "/admin/analytics", "/admin/analytics/produtos", "/admin/atencao", "/admin/busca", "/admin/canais", "/admin/custos", "/admin/financeiro", "/admin/insights", "/admin/operacao", "/admin/pedidos", "/admin/pos-venda"],
  estoque: ["/admin", "/admin/categorias", "/admin/custos", "/admin/estoque", "/admin/precos", "/admin/produtos", "/admin/promocoes"],
  atendimento: ["/admin", "/admin/atendimento", "/admin/avaliacoes", "/admin/operacao", "/admin/orcamentos", "/admin/pedidos", "/admin/perguntas", "/admin/pos-venda"],
};

/** O mapa de rotas (middleware) como estava: reorganizar o menu não toca nele. */
const ROTAS_ANTES = "/admin/produtos:products.read /admin/categorias:products.read /admin/marcas:products.read /admin/precos:products.write /admin/promocoes:products.write /admin/cupons:coupons.write /admin/parceiros:coupons.write /admin/estoque:inventory.write /admin/custos:costs.read /admin/pedidos:orders.read /admin/operacao:orders.read /admin/pos-venda:orders.read /admin/atendimento:support.read /admin/perguntas:product_feedback.moderate /admin/avaliacoes:product_feedback.moderate /admin/privacidade:privacy.manage /admin/indicadores:finance.read /admin/analytics:finance.read /admin/insights:finance.read /admin/busca:finance.read /admin/atencao:finance.read /admin/canais:finance.read /admin/orcamentos:quotes.write /admin/carrinhos:shared_carts.write /admin/financeiro:finance.read /admin/frete:settings.write /admin/status:settings.write /admin/importacao:integrations.write /admin/integracoes:integrations.write /admin/clientes:customers.overview /admin/empresa:settings.write /admin/politicas:settings.write /admin/guias:settings.write /admin/trabalhos:portfolio.write /admin/pacotes:settings.write /admin/usuarios:users.write";

const telas = (has: (p: string) => boolean) => visibleNav(has).flatMap((g) => g.items.map((i) => i.href));

describe("menu do painel — 11 entradas com abas", () => {
  it("são 11 entradas, nesta ordem, com os nomes aprovados", () => {
    expect(adminNav.map((g) => g.group)).toEqual(ENTRADAS.map(([nome]) => nome));
  });
  it.each(ENTRADAS)("%s: as abas previstas, na ordem e com os nomes (uma tela nova entra DEPOIS delas)", (nome, abas) => {
    const itens = adminNav.find((g) => g.group === nome)!.items.filter((i) => i.implemented !== false);
    expect(itens.slice(0, abas.length).map((i) => [i.href, i.label])).toEqual(abas);
  });
  it("nenhuma tela se perdeu nem se repetiu", () => {
    const todos = adminNav.flatMap((g) => g.items.map((i) => i.href));
    for (const href of Object.keys(PERMISSAO_ANTES)) expect(todos.filter((h) => h === href), href).toHaveLength(1);
    expect(new Set(todos).size).toBe(todos.length);
  });
  it("os quatro papéis veem EXATAMENTE as mesmas telas de antes", () => {
    for (const [papel, antes] of Object.entries(TELAS_POR_PAPEL_ANTES)) {
      const permissoes: readonly string[] = roles[papel as keyof typeof roles];
      expect(telas((p) => permissoes.includes(p)).sort(), papel).toEqual(antes);
    }
  });
  it("a permissão de cada tela é a MESMA de antes", () => {
    for (const i of adminMenu) if (i.href in PERMISSAO_ANTES) expect(i.permission, i.href).toBe(PERMISSAO_ANTES[i.href]);
  });
  it("o mapa de rotas (a 2ª barreira, do middleware) não mudou em nada", () => {
    // única entrada nova permitida: a rota de TESTE do R-234 (404 em produção), com a permissão mais restrita; tudo o mais continua idêntico
    const ROTA_DE_TESTE = "/admin/dev-forcar-erro:users.write";
    expect(routePermissions.filter((r) => r.href === "/admin/dev-forcar-erro")).toHaveLength(1);
    expect(routePermissions.map((r) => `${r.href}:${r.permission}`).filter((x) => x !== ROTA_DE_TESTE).join(" ")).toBe(ROTAS_ANTES);
    for (const [href, permissao] of Object.entries(PERMISSAO_ANTES)) if (permissao) { expect(permissionForAdminPath(href), href).toBe(permissao); expect(permissionForAdminPath(`${href}/algum-id`), `${href}/:id`).toBe(permissao); }
  });
  it("sem nenhuma permissão sobra só a visão geral; nunca há entrada vazia", () => {
    expect(telas(() => false)).toEqual(["/admin"]);
    expect(visibleNav(() => false).map((g) => g.group)).toEqual(["Início"]);
    expect(visibleNav(() => true).every((g) => g.items.length > 0)).toBe(true);
    for (const papel of ["atendimento", "financeiro", "estoque"] as const) expect(roles[papel]).not.toContain("customers.overview");
  });
  it("entradas com nomes únicos; nenhuma com mais de 6 abas (cabe na tela do celular)", () => {
    expect(new Set(adminNav.map((g) => g.group.toLowerCase())).size).toBe(adminNav.length);
    for (const g of adminNav) expect(g.items.length, g.group).toBeLessThanOrEqual(6);
  });
});
