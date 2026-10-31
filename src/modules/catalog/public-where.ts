/**
 * Regra de publicação de CATEGORIA na loja (única): ativa e não excluída. Usada pela página da categoria (`publicCategory`) e pelo redirecionamento
 * de endereço antigo (`slug-redirects.ts`) — para o redirecionamento nunca mandar para uma página que daria 404. A do produto é `publicWhere`
 * (`products.public-repo.ts`).
 */
export const publicCategoryWhere = { isActive: true, deletedAt: null } as const;
