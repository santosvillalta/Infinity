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
} as const;
