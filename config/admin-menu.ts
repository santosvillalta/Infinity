import type { Permission } from "./roles";

/**
 * Navegação do painel (Etapa 23A): itens agrupados por assunto, em linguagem comercial.
 * `implemented: false` = tela ainda não construída — não aparece no menu (evita link 404).
 * Esconder item NÃO substitui autorização: o middleware usa este mapa e cada serviço revalida.
 */
export type AdminMenuItem = { label: string; href: string; permission: Permission | null; description?: string; stage: number; implemented?: boolean };
export type AdminMenuGroup = { group: string; items: AdminMenuItem[] };

export const adminNav: AdminMenuGroup[] = [
  { group: "Início", items: [
    { label: "Visão geral", href: "/admin", permission: null, description: "Resumo do dia, do mês e o que precisa de atenção", stage: 6 },
    { label: "Centro de atenção", href: "/admin/atencao", permission: "finance.read", description: "O que olhar primeiro, com prioridade explicada", stage: 23 },
  ] },
  { group: "Vendas", items: [
    { label: "Operação de hoje", href: "/admin/operacao", permission: "orders.read", description: "O que despachar e a próxima ação de cada pedido", stage: 23 },
    { label: "Pedidos", href: "/admin/pedidos", permission: "orders.read", description: "Acompanhar, preparar e enviar", stage: 15 },
    { label: "Pós-venda", href: "/admin/pos-venda", permission: "orders.read", description: "Solicitações de cancelamento e devolução dos clientes", stage: 24 },
    { label: "Atendimento", href: "/admin/atendimento", permission: "support.read", description: "Conversas com clientes: fila, respostas e notas internas", stage: 26 },
    { label: "Orçamentos", href: "/admin/orcamentos", permission: "quotes.write", description: "Pedidos de orçamento e conversão em venda", stage: 16 },
    { label: "Clientes", href: "/admin/clientes", permission: "customers.read", stage: 15, implemented: false },
  ] },
  { group: "Catálogo", items: [
    { label: "Produtos", href: "/admin/produtos", permission: "products.read", description: "Cadastro, fotos, ofertas e publicação", stage: 7 },
    { label: "Categorias e marcas", href: "/admin/categorias", permission: "products.read", description: "Organização da loja", stage: 7 },
    { label: "Preços", href: "/admin/precos", permission: "products.write", description: "Preço de venda, promoções por oferta e faixas", stage: 9 },
    { label: "Promoções", href: "/admin/promocoes", permission: "products.write", description: "Central de promoções: campanhas, calendário comercial e sugestões", stage: 9 },
  ] },
  { group: "Operação", items: [
    { label: "Estoque", href: "/admin/estoque", permission: "inventory.write", description: "Entradas, saídas, inventário e alertas", stage: 8 },
    { label: "Frete", href: "/admin/frete", permission: "settings.write", description: "Origem, retirada e tabela própria", stage: 13 },
  ] },
  { group: "Financeiro", items: [
    { label: "Relatórios", href: "/admin/financeiro", permission: "finance.read", description: "Faturamento, lucro, margem e canais", stage: 17 },
    { label: "Custos", href: "/admin/custos", permission: "costs.read", description: "Custo por produto, com histórico", stage: 9 },
  ] },
  { group: "Inteligência", items: [
    { label: "Insights", href: "/admin/insights", permission: "finance.read", description: "Leituras automáticas dos números, com evidência e confiança", stage: 23 },
    { label: "Busca inteligente", href: "/admin/busca", permission: "finance.read", description: "O que procuram, onde não encontram e termos sugeridos", stage: 24 },
    { label: "Funil de compra", href: "/admin/analytics", permission: "finance.read", description: "Visualização → carrinho → checkout → compra, no site", stage: 23 },
    { label: "Comparar produtos", href: "/admin/analytics/produtos", permission: "finance.read", description: "Interesse, conversão, vendas e estoque lado a lado", stage: 23 },
    { label: "Desempenho por canal", href: "/admin/canais", permission: "finance.read", description: "Site Infinity e Mercado Livre, com total consolidado", stage: 23 },
    { label: "Infinity AI", href: "/admin/ia", permission: "ai.query", description: "Perguntas sobre a loja respondidas com dados reais — só consulta e análise", stage: 27 },
  ] },
  { group: "Canais", items: [
    { label: "Importação", href: "/admin/importacao", permission: "integrations.write", description: "Vendas do Mercado Livre por arquivo", stage: 18 },
    { label: "Integrações", href: "/admin/integracoes", permission: "integrations.write", description: "Situação das conexões externas", stage: 20 },
  ] },
  { group: "Administração", items: [
    { label: "Status da loja", href: "/admin/status", permission: "settings.write", description: "O que falta para vender de verdade", stage: 23 },
    { label: "Dados da empresa", href: "/admin/empresa", permission: "settings.write", description: "Razão social, CNPJ, endereço e contatos", stage: 23 },
    { label: "Políticas", href: "/admin/politicas", permission: "settings.write", description: "Privacidade, trocas, envio e garantia", stage: 23 },
    { label: "Usuários e acessos", href: "/admin/usuarios", permission: "users.write", description: "Quem entra no painel e o que pode fazer", stage: 23 },
  ] },
];

/** Lista plana (compatibilidade + middleware). */
export const adminMenu: AdminMenuItem[] = adminNav.flatMap((g) => g.items);

/**
 * Grupos visíveis para o usuário: só itens implementados e permitidos. `hidden`: rotas de funções desligadas no deploy
 * (ex.: Infinity AI com `AI_CHAT_ENABLED=false` — o padrão): sem item no menu, o painel fica como sem a função.
 */
export function visibleNav(has: (p: Permission) => boolean, opts: { hidden?: readonly string[] } = {}): AdminMenuGroup[] {
  return adminNav
    .map((g) => ({ group: g.group, items: g.items.filter((i) => i.implemented !== false && !opts.hidden?.includes(i.href) && (i.permission === null || has(i.permission))) }))
    .filter((g) => g.items.length > 0);
}

/** Item correspondente a uma rota (prefixo mais longo) — usado para título e destaque no menu. */
export function menuItemForPath(pathname: string): AdminMenuItem | undefined {
  return adminMenu.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
}

/**
 * Permissão exigida por ROTA. Independe do menu: rotas que não aparecem na navegação (ex.: /admin/marcas,
 * alcançada por dentro de Categorias) continuam protegidas. Os serviços revalidam de qualquer forma.
 */
export const routePermissions: { href: string; permission: Permission }[] = [
  { href: "/admin/produtos", permission: "products.read" },
  { href: "/admin/categorias", permission: "products.read" },
  { href: "/admin/marcas", permission: "products.read" },
  { href: "/admin/precos", permission: "products.write" },
  { href: "/admin/promocoes", permission: "products.write" },
  { href: "/admin/estoque", permission: "inventory.write" },
  { href: "/admin/custos", permission: "costs.read" },
  { href: "/admin/pedidos", permission: "orders.read" },
  { href: "/admin/operacao", permission: "orders.read" },
  { href: "/admin/pos-venda", permission: "orders.read" },
  { href: "/admin/atendimento", permission: "support.read" },
  { href: "/admin/indicadores", permission: "finance.read" },
  { href: "/admin/analytics", permission: "finance.read" },
  { href: "/admin/insights", permission: "finance.read" },
  { href: "/admin/busca", permission: "finance.read" },
  { href: "/admin/atencao", permission: "finance.read" },
  { href: "/admin/canais", permission: "finance.read" },
  { href: "/admin/ia", permission: "ai.query" },
  { href: "/admin/orcamentos", permission: "quotes.write" },
  { href: "/admin/financeiro", permission: "finance.read" },
  { href: "/admin/frete", permission: "settings.write" },
  { href: "/admin/status", permission: "settings.write" },
  { href: "/admin/importacao", permission: "integrations.write" },
  { href: "/admin/integracoes", permission: "integrations.write" },
  { href: "/admin/clientes", permission: "customers.read" },
  { href: "/admin/empresa", permission: "settings.write" },
  { href: "/admin/politicas", permission: "settings.write" },
  { href: "/admin/usuarios", permission: "users.write" },
];

export function permissionForAdminPath(pathname: string): Permission | null | undefined {
  const match = routePermissions.filter((r) => pathname === r.href || pathname.startsWith(`${r.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match ? match.permission : undefined;
}
