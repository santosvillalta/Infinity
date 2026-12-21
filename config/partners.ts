/**
 * Link de parceiro (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md). Constantes; o cadastro de cada parceiro (nome, apelido, %, dias,
 * e-mail) fica no banco e é editado em Painel › Parceiros. O teto do % é o MESMO dos cupons (`config/coupons.ts`): o desconto é um cupom.
 */
export const partnersConfig = {
  /** cookie com o clique no link: só `apelido.expira.assinatura` (nenhum dado pessoal) */
  cookieName: "infinity_parceiro",
  /** parâmetro aceito em qualquer página da loja (`?parceiro=rgbtech`) */
  queryParam: "parceiro",
  /** caminho do link (`/parceiro/rgbtech`) */
  linkPath: "/parceiro",
  /** dias que o clique vale: padrão sugerido na tela e teto (o banco confere 1..90) */
  defaultCookieDays: 7,
  maxCookieDays: 90,
  /** prefixo do código INTERNO do cupom do parceiro (nunca digitável: o motor recusa cupom de parceiro fora do cookie) */
  couponCodePrefix: "PARCEIRO-",
  /** logo do parceiro (PR 2, LINK_PARCEIRO.md §14): teto do arquivo enviado. PNG, JPEG ou WebP (tipo pelo conteúdo); a loja mostra a versão leve. */
  logoMaxBytes: 2 * 1024 * 1024,
  /** lado máximo da logo, em pixels (r251 L-1): acima disso a fábrica de fotos não faz a versão leve, e o celular baixaria o original em toda página */
  logoMaxSidePx: 4000,
  /** largura da versão leve da logo (uma das larguras de `config/photo-variants.ts`): a faixa mostra a logo com 28–36 px de altura */
  logoVariantWidth: 320,
  /** o desconto automático do parceiro conta para o pedido mínimo? Dono, 20/12/2026: NÃO (o cupom digitado continua contando) — §15, `order-minimum.ts` */
  discountCountsForMinimum: false as boolean,
} as const;
