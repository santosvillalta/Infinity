/** Defaults exibíveis. Valores reais vêm de `settings` no banco; estes são provisórios e visivelmente marcados. */
export const storeDefaults = {
  name: "Infinity Technology",
  legalName: "[CONFIGURAR_EMPRESA]",
  cnpj: "[CONFIGURAR_EMPRESA]",
  originZip: "[CONFIGURAR_CEP_ORIGEM]",
  whatsappNumber: "[CONFIGURAR_WHATSAPP]",
  email: "[CONFIGURAR_EMAIL]",
  timezone: "America/Sao_Paulo",
  currency: "BRL",
  locale: "pt-BR",
} as const;
