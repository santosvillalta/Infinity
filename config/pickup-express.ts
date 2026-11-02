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
  /** §3.1: 5 tentativas erradas bloqueiam até "gerar código novo" (com o código do aplicativo) */
  maxCodeAttempts: 5,
  /** Decisão 16 do dono (02/11): a região aparece ANTES de pagar, para o cliente estimar a corrida; o endereço completo, só depois. Padrão do setting `pickup.express.region`. */
  defaultRegion: "Jabaquara",
} as const;

const hourText = (minute: number) => `${Math.floor(minute / 60)}h${minute % 60 ? String(minute % 60).padStart(2, "0") : ""}`;
/** M-2 da revisão do #214: o horário por extenso sai da configuração, nunca escrito à mão (é texto que o cliente aceita antes de pagar). Dias seguidos com o mesmo horário viram "segunda a sexta". */
export function pickupHoursLabel(hours: Record<number, readonly [number, number] | null> = pickupExpressConfig.hours) {
  const names = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const groups: { from: number; to: number; h: readonly [number, number] }[] = [];
  for (let d = 0; d < 7; d++) {
    const h = hours[d]; if (!h) continue;
    const last = groups[groups.length - 1];
    if (last && last.to === d - 1 && last.h[0] === h[0] && last.h[1] === h[1]) last.to = d; else groups.push({ from: d, to: d, h });
  }
  const parts = groups.map((g) => `${names[g.from]}${g.to > g.from ? ` a ${names[g.to]}` : ""}, das ${hourText(g.h[0])} às ${hourText(g.h[1])}`);
  if (!parts.length) return "sem horário definido";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}, e ${parts[parts.length - 1]}`;
}

/** "DD/MM às HH:MM" no fuso da loja: o comprovante da retirada (página do pedido, e-mail e painel falam igual — decisão 13 do dono). */
export function pickupWhenLabel(at: Date) {
  const f = (o: Intl.DateTimeFormatOptions) => at.toLocaleString("pt-BR", { timeZone: pickupExpressConfig.timeZone, ...o });
  return `${f({ day: "2-digit", month: "2-digit" })} às ${f({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}

/** Identificador do provedor no frete e em `shippingSelected.provider`; constante pura porque a tela do checkout (cliente) também a usa. */
export const PICKUP_EXPRESS_PROVIDER = "pickup_express";
/** Decisão 15 do dono (02/11): nunca "Grátis" aqui — a loja não cobra, mas o cliente paga a corrida. É o que aparece no lugar do preço, em toda tela. */
export const PICKUP_EXPRESS_PRICE_LABEL = "Corrida por sua conta";
export const PICKUP_EXPRESS_PRICE_HINT = "Você chama e paga o Uber, 99 ou motoboy direto no app.";
export const isPickupExpressOptionId = (id: string | null | undefined) => !!id && id.startsWith(`${PICKUP_EXPRESS_PROVIDER}:`);
