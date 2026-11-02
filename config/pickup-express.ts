/**
 * Retirada expressa por app (Uber/99/motoboy) — padrões do dono (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §10, 01/11/2026).
 * Tudo aqui é o PADRÃO; o painel (PR C) pode mudar horário e limites. A chave geral fica desligada por padrão.
 */
export const pickupExpressConfig = {
  /** settings: chave geral (padrão: desligada — banco novo e existente) */
  enabledKey: "pickup.express.enabled",
  timeZone: "America/Sao_Paulo",
  /** §10.1: seg–sex 9h–18h, sábado 9h–13h, domingo fechado (0 = domingo … 6 = sábado; minutos desde 0h) */
  hours: {
    0: null, 1: [540, 1080], 2: [540, 1080], 3: [540, 1080], 4: [540, 1080], 5: [540, 1080], 6: [540, 780],
  } as Record<number, readonly [open: number, close: number] | null>,
  /** §10.5: "pronto em até 60 min" depois do pagamento, dentro do horário */
  prepMinutes: 60,
  /** §10.2: só SP capital (CEPs 01000-000–05999-999 e 08000-000–08499-999) */
  zipRanges: [["01000000", "05999999"], ["08000000", "08499999"]] as const,
  /** §10.4: cabe em moto */
  maxWeightGrams: 10_000,
  maxSideMm: 500,
  /** §10.8: acima disso, confirmação extra pelo WhatsApp antes de entregar */
  highValueCents: 150_000,
  /** §10.9: avisar o dono depois de N dias sem retirada (nada é cancelado sozinho) */
  staleDays: 3,
  /** §3: o código tem 6 dígitos; o segredo precisa de pelo menos 32 caracteres */
  codeDigits: 6,
  minSecretLength: 32,
} as const;

/** Identificador do provedor no frete e em `shippingSelected.provider`; constante pura porque a tela do checkout (cliente) também a usa. */
export const PICKUP_EXPRESS_PROVIDER = "pickup_express";
export const isPickupExpressOptionId = (id: string | null | undefined) => !!id && id.startsWith(`${PICKUP_EXPRESS_PROVIDER}:`);
