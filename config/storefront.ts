/** Composição da Home pública (Etapa 24A.2). Só apresentação: não altera catálogo, preço nem estoque. */
export const storefrontHome = {
  /** Categorias raiz exibidas na Home, nesta ordem (slugs de `categories`). Slug inexistente/inativo é ignorado. */
  categorySlugs: ["pixels-lampadas", "modulos-pcb", "placas-receptoras", "controladoras", "fontes", "cabos", "conectores", "kits-manutencao"],
  /** Produtos na vitrine: `products` no computador (a partir de `lg`); `productsMobile` no celular/tablet (abaixo de `lg`).
   *  Arq 42 (19/11/2026, pedido do dono): no celular a vitrine é o foco da página inicial — 12 produtos (antes 4) + "Ver todos". */
  products: 8,
  productsMobile: 12,
  /** Cartões da vitrine com foto prioritária (eager + fetchPriority alta): os que aparecem na 1ª tela do celular (r238 M1). */
  productsPriority: 2,
} as const;

/** Exemplos de busca (Home e busca vazia) com identificadores que existem no catálogo da loja — não são "mais buscados". */
export const searchExamples = ["Pixel P3.9", "PCB P2.9", "MRV208", "DH7508"] as const;

/** Catálogo: itens por página (fixo — o navegador não escolhe o tamanho da página). */
export const catalogPageSize = 24;

/**
 * R-186: cache das chaves de ordenação por preço da vitrine (só ORDEM e filtros; o cartão é calculado na hora). Desligado nos testes
 * unitários/de banco (cada teste muda preço e confere na hora); o teste do próprio cache liga com `setCatalogSortCacheTtlForTests`.
 */
export const catalogSortCache = { ttlMs: process.env.NODE_ENV === "test" ? 0 : 60_000, maxEntries: 50 } as const;

/** Página de produto: atributos (slugs de `attributes`) exibidos em "Compatibilidade e aplicação";
 *  os demais atributos preenchidos vão para "Especificações técnicas". */
export const productPage = {
  compatibilityAttributes: ["pitch", "ambiente", "compatibilidade"],
} as const;
