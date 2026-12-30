/**
 * Marca da loja em TEXTO (fonte única — os textos do painel e, nos próximos passos, da loja leem daqui, não escrevem o nome).
 * `shortName`: o nome como está nos textos corridos ("a equipe da Infinity"); o nome completo de exibição é `storeDefaults.name`.
 * `article`: gênero da marca em português ("a" → "da/na/pela"; "o" → "do/no/pelo") — usado por `src/lib/brand-text.ts`.
 * `slug`: para nomes de arquivo que o cliente baixa. Arquivo (e não banco) de propósito: tela de erro e modo manutenção não dependem do banco.
 * Prefixos internos (cookies, backup, chaves do navegador) NÃO usam estes valores: trocá-los quebraria sessão, carrinho e backups já feitos.
 */
export const storeBrand = {
  shortName: "Infinity",
  article: "a",
  slug: "infinity",
} as const;

/** Defaults exibíveis. Valores reais vêm de `settings` no banco; estes são provisórios e visivelmente marcados. */
export const storeDefaults = {
  /** Nome da loja decidido pelo dono em 10/11/2026 ("Infinity LED"). O logo (vetor) continua com "technology" até o dono decidir trocar a arte. */
  name: "Infinity LED",
  legalName: "[CONFIGURAR_EMPRESA]",
  cnpj: "[CONFIGURAR_EMPRESA]",
  originZip: "[CONFIGURAR_CEP_ORIGEM]",
  whatsappNumber: "[CONFIGURAR_WHATSAPP]",
  email: "[CONFIGURAR_EMAIL]",
  timezone: "America/Sao_Paulo",
  currency: "BRL",
  locale: "pt-BR",
} as const;

/** Arquivos da marca usados pelo servidor, em `public/`. Para mudar a marca, trocam-se os arquivos ou os caminhos aqui. */
export const storeBrandFiles = {
  symbolOnDark: "brand/infinity-simbolo-escuro.svg",
  /** imagem de compartilhamento da loja (páginas sem foto; link vencido ou desligado) */
  shareDefault: "brand/og-infinity.png",
  /** imagem fixa do carrinho por link: traz o nome desenhado — se o nome mudar, gerar de novo (`renderReserveArt`) */
  sharedCartReserve: "brand/separado-reserva.jpg",
  sharedCartDownloadName: "carrinho-infinity.jpg",
} as const;
