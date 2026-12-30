/**
 * PROMOÇÕES (Etapa 26A.4) — limites, parâmetros das sugestões e calendário comercial num lugar só.
 * Nada aqui muda preço: sugestões são SUGESTÕES (a pessoa revisa e confirma) e o calendário só lembra.
 * Datas de marketplace são REFERÊNCIA (confirme as datas oficiais de cada canal); datas do setor são HIPÓTESES
 * a ajustar ao histórico da loja. Sem scraping: o calendário é calculado aqui + eventos manuais (tabela commercial_events).
 */

import { brand } from "@config/brand-text";

export const promotionLimits = {
  nameMin: 2, nameMax: 120, descriptionMax: 500,
  percentMin: 1, percentMax: 90,
  /** duração máxima de uma promoção (dias) — acima disso vira "preço", não campanha */
  maxDurationDays: 120,
  /** até quantos produtos por promoção de escopo "produtos" */
  maxProducts: 200,
  /** prévia: até quantas ofertas mostrar linha a linha */
  previewMaxRows: 300,
  /** margem abaixo deste valor pede confirmação explícita (além da margem mínima da loja em settings) */
  lowMarginWarnPp: 5,
} as const;

/** Estados derivados (não há coluna de estado: vem de published_at, is_active e das datas). */
export const PROMOTION_STATUS = {
  draft: { label: "Rascunho", tone: "neutral" as const, hint: "Não vale para o cliente até ser publicada." },
  scheduled: { label: "Agendada", tone: "info" as const, hint: "Publicada; começa na data de início." },
  active: { label: "Ativa", tone: "success" as const, hint: "Valendo agora para o cliente." },
  paused: { label: "Pausada", tone: "warning" as const, hint: "Publicada, mas desligada — não vale para o cliente." },
  ended: { label: "Encerrada", tone: "neutral" as const, hint: "Já terminou." },
} as const;
export type PromotionStatus = keyof typeof PROMOTION_STATUS;

/**
 * Sugestões determinísticas (modules/promotions/suggestions.ts). Janelas e limiares OPERACIONAIS — propostas iniciais,
 * NEEDS_REVIEW do negócio. Nenhuma sugestão é aplicada sozinha.
 */
export const suggestionConfig = {
  /** janela de histórico para ritmo de vendas e comportamento */
  lookbackDays: 30,
  /** "campeão": entre os N mais vendidos do período e com margem acima da mínima + folga */
  championTop: 3, championMarginBufferPp: 10,
  /** "estoque parado": com estoque e sem venda há X dias (mesma regra do insight estoque_sem_giro) */
  staleDays: 60, staleMinAvailable: 1,
  /** "boa conversão": conversão ≥ X com amostra ≥ Y sessões — tentar promoção curta para ganhar volume */
  goodConversionRate: 0.05, goodConversionMinSessions: 30,
  /** "carrinho sem compra": abandono ≥ X com ≥ Y sessões de carrinho */
  cartAbandonRate: 0.7, cartMinSessions: 10,
  /** "kit complementar": produtos comprados juntos em ≥ N pedidos */
  pairMinOrders: 3,
  /** "quantidade": pedidos com ≥ N pacotes em ≥ X% das vendas do produto → sugere faixa de preço (tela de Preços) */
  bulkMinQty: 2, bulkShare: 0.4, bulkMinOrders: 5,
  /** "reativação": vendeu antes e parou há X dias */
  reactivationQuietDays: 30, reactivationMinPastUnits: 5,
  /** desconto sugerido: padrão, teto e piso (percentual). Sempre limitado para manter a margem mínima quando há custo */
  defaultPercent: 10, maxPercent: 25, minPercent: 3,
  /** sem custo cadastrado: desconto conservador (margem desconhecida) */
  unknownCostPercent: 5,
  /** duração sugerida (dias) por tipo */
  durations: { champion: 7, stale: 14, conversion: 3, cart: 5, pair: 14, reactivation: 7, flash: 1, category: 10, seasonal: 7 },
  /** quantas sugestões mostrar por tipo */
  perType: 3,
} as const;

// ------------------------------------------------------------------ calendário comercial (calculado por ano)
export type CalendarKind = "seasonal" | "marketplace" | "internal" | "sector";
export const CALENDAR_KIND_LABEL: Record<CalendarKind, string> = { seasonal: "Data sazonal", marketplace: "Marketplace (referência)", internal: `Campanha ${brand.of}`, sector: "Setor (hipótese)" };
export type CalendarEntry = { key: string; name: string; kind: CalendarKind; start: string; end: string; prepDays: number; note?: string; source: "system" | "manual"; id?: string };

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
/** último dia da semana `wd` (0=dom) do mês */
function lastWeekday(y: number, m: number, wd: number) { const d = new Date(Date.UTC(y, m, 0)); while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() - 1); return d; }
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
/** Páscoa (algoritmo de Meeus/Jones/Butcher) — base do Carnaval */
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}

/** Datas do sistema para um ano. */
export function systemCalendar(y: number): CalendarEntry[] {
  const bf = lastWeekday(y, 11, 5);                        // Black Friday: última sexta de novembro
  const carnaval = addDays(easter(y), -47);                 // terça de Carnaval
  const MKT = "Referência: confirme as datas oficiais e as regras de participação no painel do marketplace.";
  const SET = "Hipótese do setor — ajuste com o histórico de vendas da loja.";
  return [
    { key: `volta-aulas-${y}`, name: "Volta às aulas", kind: "seasonal", start: iso(y, 1, 15), end: iso(y, 2, 15), prepDays: 14, source: "system" },
    { key: `carnaval-${y}`, name: "Carnaval (eventos com painéis)", kind: "sector", start: isoOf(addDays(carnaval, -21)), end: isoOf(carnaval), prepDays: 21, note: SET, source: "system" },
    { key: `consumidor-${y}`, name: "Dia do Consumidor", kind: "seasonal", start: iso(y, 3, 10), end: iso(y, 3, 16), prepDays: 14, source: "system" },
    { key: `ml-aniversario-${y}`, name: "Aniversário Mercado Livre", kind: "marketplace", start: iso(y, 8, 1), end: iso(y, 8, 7), prepDays: 21, note: MKT, source: "system" },
    { key: `99-${y}`, name: "9.9 (Shopee e outros)", kind: "marketplace", start: iso(y, 9, 9), end: iso(y, 9, 9), prepDays: 14, note: MKT, source: "system" },
    { key: `cliente-${y}`, name: "Dia do Cliente", kind: "seasonal", start: iso(y, 9, 15), end: iso(y, 9, 15), prepDays: 14, source: "system" },
    { key: `1010-${y}`, name: "10.10 (Shopee e outros)", kind: "marketplace", start: iso(y, 10, 10), end: iso(y, 10, 10), prepDays: 14, note: MKT, source: "system" },
    { key: `fim-ano-eventos-${y}`, name: "Temporada de fim de ano (eventos e vitrines)", kind: "sector", start: iso(y, 10, 15), end: iso(y, 12, 15), prepDays: 30, note: SET, source: "system" },
    { key: `1111-${y}`, name: "11.11 (Shopee e outros)", kind: "marketplace", start: iso(y, 11, 11), end: iso(y, 11, 11), prepDays: 21, note: MKT, source: "system" },
    { key: `black-friday-${y}`, name: "Black Friday", kind: "seasonal", start: isoOf(bf), end: isoOf(addDays(bf, 2)), prepDays: 30, source: "system" },
    { key: `cyber-monday-${y}`, name: "Cyber Monday", kind: "seasonal", start: isoOf(addDays(bf, 3)), end: isoOf(addDays(bf, 3)), prepDays: 30, source: "system" },
    { key: `1212-${y}`, name: "12.12 (Shopee e outros)", kind: "marketplace", start: iso(y, 12, 12), end: iso(y, 12, 12), prepDays: 21, note: MKT, source: "system" },
    { key: `natal-${y}`, name: "Natal", kind: "seasonal", start: iso(y, 12, 1), end: iso(y, 12, 24), prepDays: 21, source: "system" },
    { key: `ano-novo-${y}`, name: "Ano Novo", kind: "seasonal", start: iso(y, 12, 26), end: iso(y, 12, 31), prepDays: 14, source: "system" },
  ];
}
