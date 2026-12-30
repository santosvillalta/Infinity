import type { Permission } from "./roles";
import { brand } from "@config/brand-text";

/**
 * Navegação do painel (docs/03-funcionalidades/PAINEL_MENU.md): 11 entradas; cada GRUPO é uma linha do menu e os ITENS dele são as
 * abas no alto da tela, nesta ordem (a entrada abre a primeira aba que a pessoa pode ver). Só a organização e os nomes mudaram:
 * rotas e permissões são as de antes. `keywords` alimenta a busca "Ir para uma tela" (nomes antigos e palavras comuns).
 * `implemented: false` = tela ainda não construída — não aparece no menu (evita link 404).
 * Esconder item NÃO substitui autorização: o middleware usa o mapa de rotas e cada serviço revalida.
 */
export type AdminMenuItem = { label: string; href: string; permission: Permission | null; description?: string; keywords?: string; stage: number; implemented?: boolean };
export type AdminMenuGroup = { group: string; items: AdminMenuItem[] };

export const adminNav: AdminMenuGroup[] = [
  { group: "Início", items: [
    { label: "Visão geral", href: "/admin", permission: null, description: "Resumo do dia, do mês e o que precisa de atenção", keywords: "inicio resumo painel", stage: 6 },
    { label: "Centro de atenção", href: "/admin/atencao", permission: "finance.read", description: "O que olhar primeiro, com prioridade explicada", keywords: "alertas pendencias prioridade", stage: 23 },
  ] },
  { group: "Pedidos", items: [
    { label: "Todos os pedidos", href: "/admin/pedidos", permission: "orders.read", description: "Acompanhar, preparar e enviar", keywords: "vendas compras", stage: 15 },
    { label: "Despachar hoje", href: "/admin/operacao", permission: "orders.read", description: "O que despachar e a próxima ação de cada pedido", keywords: "operacao de hoje entregas envio separar", stage: 23 },
    { label: "Cancelamentos e devoluções", href: "/admin/pos-venda", permission: "orders.read", description: "Solicitações de cancelamento e devolução dos clientes", keywords: "pos venda devolucao cancelamento arrependimento estorno troca", stage: 24 },
  ] },
  { group: "Orçamentos", items: [
    { label: "Orçamentos", href: "/admin/orcamentos", permission: "quotes.write", description: "Pedidos de orçamento e conversão em venda", keywords: "orcamento proposta", stage: 16 },
    // R-232 (docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md): a loja monta o carrinho e manda por link — só o Administrador
    { label: "Carrinho para cliente", href: "/admin/carrinhos", permission: "shared_carts.write", description: "Montar um carrinho e enviar por link no WhatsApp", keywords: "carrinho link whatsapp zap montar pedido separado", stage: 31 },
  ] },
  { group: "Mensagens", items: [
    { label: "Conversas", href: "/admin/atendimento", permission: "support.read", description: "Conversas com clientes: fila, respostas e notas internas", keywords: "atendimento suporte chat", stage: 26 },
    // PR 2 (docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.2): perguntas públicas da página do produto, antes de irem à loja
    { label: "Perguntas", href: "/admin/perguntas", permission: "product_feedback.moderate", description: "Perguntas públicas dos produtos: responder, publicar ou recusar", keywords: "duvidas dos produtos", stage: 29 },
    // PR 3: avaliações de quem comprou e recebeu — responder e ocultar SÓ o texto com motivo (nunca apagar nem mudar a nota)
    { label: "Avaliações", href: "/admin/avaliacoes", permission: "product_feedback.moderate", description: "Avaliações com estrelas: responder e ocultar texto com motivo", keywords: "estrelas opiniao", stage: 29 },
  ] },
  { group: "Produtos", items: [
    { label: "Produtos", href: "/admin/produtos", permission: "products.read", description: "Cadastro, fotos, ofertas e publicação", keywords: "catalogo fotos videos cadastro", stage: 7 },
    { label: "Categorias e marcas", href: "/admin/categorias", permission: "products.read", description: "Organização da loja", keywords: "categoria marca marcas", stage: 7 },
    { label: "Preços", href: "/admin/precos", permission: "products.write", description: "Preço de venda, promoções por oferta e faixas", keywords: "preco valor", stage: 9 },
    { label: "Custos", href: "/admin/custos", permission: "costs.read", description: "Custo por produto, com histórico", keywords: "custo", stage: 9 },
  ] },
  { group: "Estoque", items: [
    { label: "Estoque", href: "/admin/estoque", permission: "inventory.write", description: "Entradas, saídas, inventário e alertas", keywords: "entrada saida inventario quantidade", stage: 8 },
  ] },
  { group: "Promoções", items: [
    { label: "Campanhas", href: "/admin/promocoes", permission: "products.write", description: "Central de promoções: campanhas, calendário comercial e sugestões", keywords: "promocao oferta desconto", stage: 9 },
    // Arq 34 (08/11, docs/03-funcionalidades/CUPONS_PAINEL.md): item novo no FIM do grupo: cupons de desconto do carrinho (ex.: VOLTEI10 dos cartões das encomendas)
    { label: "Cupons", href: "/admin/cupons", permission: "coupons.write", description: "Cupons de desconto: criar, pausar e ver os usos", keywords: "cupom desconto codigo", stage: 30 },
    // Arq 51 (20/12, docs/03-funcionalidades/LINK_PARCEIRO.md): links de parceiro com desconto automático (ex.: /parceiro/rgbtech) e as vendas que vieram deles
    { label: "Parceiros", href: "/admin/parceiros", permission: "coupons.write", description: "Links de parceiro com desconto automático: criar, pausar e ver as vendas", keywords: "parceiro link desconto", stage: 30 },
  ] },
  { group: "Clientes", items: [
    // R-223 (docs/05-seguranca/R-223_TELA_CLIENTES.md): visão geral e lista — só o Administrador (permissão própria)
    { label: "Lista de clientes", href: "/admin/clientes", permission: "customers.overview", description: "Quem tem conta e quem comprou sem conta: números, filtros e lista", keywords: "cliente contas compradores", stage: 31 },
    // LGPD, PR-L4 (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §3): registro dos pedidos do titular — só o Administrador (D-8)
    { label: "Privacidade (LGPD)", href: "/admin/privacidade", permission: "privacy.manage", description: "Pedidos de dados e de exclusão (LGPD): prazo de 15 dias e situação", keywords: "pedidos de privacidade dados pessoais exclusao", stage: 27 },
  ] },
  { group: "Relatórios", items: [
    { label: "Faturamento e lucro", href: "/admin/financeiro", permission: "finance.read", description: "Faturamento, lucro, margem e canais", keywords: "financeiro relatorios margem dinheiro", stage: 17 },
    { label: "Por canal", href: "/admin/canais", permission: "finance.read", description: `Site ${brand.name} e Mercado Livre, com total consolidado`, keywords: "desempenho por canal mercado livre site", stage: 23 },
    { label: "Funil de compra", href: "/admin/analytics", permission: "finance.read", description: "Visualização → carrinho → checkout → compra, no site", keywords: "funil visitas carrinho checkout", stage: 23 },
    { label: "Comparar produtos", href: "/admin/analytics/produtos", permission: "finance.read", description: "Interesse, conversão, vendas e estoque lado a lado", keywords: "interesse conversao", stage: 23 },
    { label: "Buscas na loja", href: "/admin/busca", permission: "finance.read", description: "O que procuram, onde não encontram e termos sugeridos", keywords: "busca inteligente termos procuram", stage: 24 },
    { label: "Insights", href: "/admin/insights", permission: "finance.read", description: "Leituras automáticas dos números, com evidência e confiança", keywords: "leituras analises", stage: 23 },
  ] },
  { group: "Páginas do site", items: [
    // Trabalhos (portfólio): docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md — só o Administrador (D-1)
    { label: "Projetos", href: "/admin/trabalhos", permission: "portfolio.write", description: "Serviços feitos: fotos e vídeos de antes e depois", keywords: "trabalhos portfolio antes e depois", stage: 28 },
    // pedido do dono (24/10): mudar os pacotes da preventiva e o que cada um inclui (TRABALHOS_E_MANUTENCAO.md §11)
    { label: "Pacotes de manutenção", href: "/admin/pacotes", permission: "settings.write", description: "Pacotes da preventiva: nomes, itens e textos da página", keywords: "manutencao preventiva", stage: 28 },
    { label: "Políticas", href: "/admin/politicas", permission: "settings.write", description: "Privacidade, trocas, envio e garantia", keywords: "privacidade trocas envio garantia textos", stage: 23 },
    // Guias para o Google (docs/03-funcionalidades/GUIAS.md): textos de ajuda que aparecem na loja
    { label: "Guias", href: "/admin/guias", permission: "settings.write", description: "Textos de ajuda da loja e do Google", keywords: "guia google ajuda artigo faixa apagada", stage: 28 },
  ] },
  { group: "Configurações", items: [
    { label: "Dados da empresa", href: "/admin/empresa", permission: "settings.write", description: "Razão social, CNPJ, endereço e contatos", keywords: "cnpj razao social endereco contato avisos", stage: 23 },
    { label: "Frete", href: "/admin/frete", permission: "settings.write", description: "Origem, retirada e tabela própria", keywords: "entrega retirada transportadora cep", stage: 13 },
    { label: "Usuários e acessos", href: "/admin/usuarios", permission: "users.write", description: "Quem entra no painel e o que pode fazer", keywords: "equipe senha acesso papel", stage: 23 },
    { label: "Integrações", href: "/admin/integracoes", permission: "integrations.write", description: "Situação das conexões externas", keywords: "conexoes mercado pago melhor envio google", stage: 20 },
    { label: "Importar vendas do ML", href: "/admin/importacao", permission: "integrations.write", description: "Vendas do Mercado Livre por arquivo", keywords: "importacao mercado livre planilha de vendas", stage: 18 },
    { label: "Status da loja", href: "/admin/status", permission: "settings.write", description: "O que falta para vender de verdade", keywords: "o que falta para vender", stage: 23 },
  ] },
];

/** Lista plana (compatibilidade + middleware). */
export const adminMenu: AdminMenuItem[] = adminNav.flatMap((g) => g.items);

/** Grupos visíveis para o usuário: só itens implementados e permitidos. */
export function visibleNav(has: (p: Permission) => boolean): AdminMenuGroup[] {
  return adminNav
    .map((g) => ({ group: g.group, items: g.items.filter((i) => i.implemented !== false && (i.permission === null || has(i.permission))) }))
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
  { href: "/admin/cupons", permission: "coupons.write" },
  { href: "/admin/parceiros", permission: "coupons.write" },
  { href: "/admin/estoque", permission: "inventory.write" },
  { href: "/admin/custos", permission: "costs.read" },
  { href: "/admin/pedidos", permission: "orders.read" },
  { href: "/admin/operacao", permission: "orders.read" },
  { href: "/admin/pos-venda", permission: "orders.read" },
  { href: "/admin/atendimento", permission: "support.read" },
  { href: "/admin/perguntas", permission: "product_feedback.moderate" },
  { href: "/admin/avaliacoes", permission: "product_feedback.moderate" },
  { href: "/admin/privacidade", permission: "privacy.manage" },
  { href: "/admin/indicadores", permission: "finance.read" },
  { href: "/admin/analytics", permission: "finance.read" },
  { href: "/admin/insights", permission: "finance.read" },
  { href: "/admin/busca", permission: "finance.read" },
  { href: "/admin/atencao", permission: "finance.read" },
  { href: "/admin/canais", permission: "finance.read" },
  { href: "/admin/orcamentos", permission: "quotes.write" },
  { href: "/admin/carrinhos", permission: "shared_carts.write" },
  { href: "/admin/financeiro", permission: "finance.read" },
  { href: "/admin/frete", permission: "settings.write" },
  { href: "/admin/status", permission: "settings.write" },
  { href: "/admin/importacao", permission: "integrations.write" },
  { href: "/admin/integracoes", permission: "integrations.write" },
  { href: "/admin/clientes", permission: "customers.overview" },
  { href: "/admin/empresa", permission: "settings.write" },
  { href: "/admin/politicas", permission: "settings.write" },
  { href: "/admin/guias", permission: "settings.write" },
  { href: "/admin/trabalhos", permission: "portfolio.write" },
  { href: "/admin/pacotes", permission: "settings.write" },
  { href: "/admin/usuarios", permission: "users.write" },
  // rota de TESTE do R-234 (dá 404 em produção): a permissão mais restrita (só o Administrador); não é item de menu
  { href: "/admin/dev-forcar-erro", permission: "users.write" },
];

export function permissionForAdminPath(pathname: string): Permission | null | undefined {
  const match = routePermissions.filter((r) => pathname === r.href || pathname.startsWith(`${r.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match ? match.permission : undefined;
}
