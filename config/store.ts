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
