export const permissions = [
  "products.read", "products.write", "inventory.write", "costs.read", "costs.write",
  "orders.read", "orders.status", "customers.read", "customers.write", "quotes.write",
  "finance.read", "settings.write", "users.write", "integrations.write", "audit.read",
  "attention.write", // 23D.3B: mudar o acompanhamento do Centro de Atenção (ler exige só finance.read)
  // Etapa 25: devolver DINHEIRO passa a ser capacidade PRÓPRIA (antes vinha embutida em orders.status).
  // Etapa 26A.0: admin + FINANCEIRO. Atendimento conversa, analisa, prepara e encaminha — NÃO movimenta dinheiro
  // (migration 20261002120000_rbac_refunds ajusta role_permissions).
  "refunds.execute",
  // Etapa 26 — atendimento (COMUNICAÇÃO). Ler / responder e escrever nota interna / atribuir, priorizar, resolver e reabrir.
  // Não concedem estorno, estoque, expedição nem fiscal: essas ações seguem nas próprias permissões e telas.
  "support.read", "support.reply", "support.manage",
  // LGPD, PR-L4 (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §3): registro dos pedidos do titular — só o Administrador (D-8: o dono atende)
  "privacy.manage",
  // Trabalhos (portfólio: fotos e vídeos de antes e depois que vão para a loja) — só o Administrador (D-1,
  // docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §3). Não dá acesso a cliente, pedido, estoque nem dinheiro.
  "portfolio.write",
  // Perguntas públicas e avaliações da página do produto (docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.2): responder/publicar,
  // recusar com motivo, levar ao particular, tirar da loja. Administrador e Atendimento. Não dá acesso a dinheiro, estoque nem pedido.
  "product_feedback.moderate",
  // Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md): criar, editar, pausar/reativar e ver os usos — só o Administrador (desconto é
  // dinheiro). Antes vinha em products.write (Estoque também), sem tela. Migration 20261108140000_coupons_permission.
  "coupons.write",
  // Painel › Clientes (docs/05-seguranca/R-223_TELA_CLIENTES.md): visão geral e lista com dados pessoais e dinheiro de TODOS os clientes —
  // só o Administrador (dono, 21/12). `customers.read` (Atendimento) não abre esta tela. Migration 20261222130000_customers_overview_permission.
  "customers.overview",
  // R-232: carrinho montado e enviado por link (aba "Carrinho para cliente") — só o Administrador (dono, 29/12).
  "shared_carts.write",
  // R-227 B2: excluir produto arquivado (tira da loja e do painel) — só o Administrador (dono, 27/12). `products.write` (Estoque) não exclui.
  "products.delete",
] as const;
export type Permission = (typeof permissions)[number];

export const roles: Record<"admin" | "financeiro" | "estoque" | "atendimento", readonly Permission[]> = {
  admin: permissions,
  financeiro: ["finance.read", "costs.read", "costs.write", "orders.read", "audit.read", "attention.write", "refunds.execute"],
  estoque: ["products.read", "products.write", "inventory.write", "costs.read"],
  atendimento: ["customers.read", "customers.write", "orders.read", "orders.status", "quotes.write", "support.read", "support.reply", "support.manage", "product_feedback.moderate"],
};
