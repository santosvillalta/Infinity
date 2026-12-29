/** R-232: carrinho montado pela loja e enviado por link (docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md). */
export const sharedCartConfig = {
  /** opções de "Link vale por", em dias (decisão do dono, 29/12) */
  validityDays: [1, 3, 7, 15, 30] as const,
  defaultValidityDays: 7,
  nameMaxLength: 80,
  // tetos da imagem guardada (entra no banco e no backup): pior caso 100 × 300 KB = 30 MB
  maxActiveLinks: 100,
  maxImageBytes: 300_000,
  /** quantos links a lista do painel mostra */
  listSize: 50,
  /** por IP confiável: folgado na página e na imagem (clientes de celular e o robô do WhatsApp dividem IP); apertado no código errado */
  limits: {
    view: { max: 300, windowMs: 60_000 },
    image: { max: 300, windowMs: 60_000 },
    unknownCode: { max: 30, windowMs: 10 * 60_000 },
  },
} as const;
