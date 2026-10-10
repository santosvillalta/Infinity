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
  // Infinity AI R1: ABRIR a consulta por IA (somente leitura). Não concede dado nenhum: cada ferramenta exige a
  // permissão do próprio dado (vendas, custo, pedidos, orçamentos…). Padrão: só admin (migration 20261023120000_ai_chat).
  "ai.query",
  // Infinity AI — Bloco 1: PREPARAR proposta (prévia validada pelo servidor) por domínio. Não executa nada nem dá direito
  // a executar no futuro; cada proposta ainda exige `ai.query` e a permissão do dado. Padrão: só admin
  // (migration 20261025120000_ai_proposals).
  "ai.propose.products", "ai.propose.inventory", "ai.propose.promotions",
  // AI-06/07: preparar propostas de preço, pedido e orçamento (mesma regra: só prévia).
  "ai.propose.prices", "ai.propose.orders", "ai.propose.quotes",
  // AI-05..07: EXECUTAR uma proposta confirmada (decisão do dono: permissão própria, separada de preparar). Sempre junto
  // com a permissão do domínio (ex.: products.write). Padrão: só admin (migration 20261027120000_ai_proposal_execution).
  "ai.execute.products", "ai.execute.inventory", "ai.execute.promotions", "ai.execute.prices", "ai.execute.orders", "ai.execute.quotes",
] as const;
export type Permission = (typeof permissions)[number];

export const roles: Record<"admin" | "financeiro" | "estoque" | "atendimento", readonly Permission[]> = {
  admin: permissions,
  financeiro: ["finance.read", "costs.read", "costs.write", "orders.read", "audit.read", "attention.write", "refunds.execute"],
  estoque: ["products.read", "products.write", "inventory.write", "costs.read"],
  atendimento: ["customers.read", "customers.write", "orders.read", "orders.status", "quotes.write", "support.read", "support.reply", "support.manage"],
};
