/**
 * Semana financeira começa na SEGUNDA-FEIRA (regra 7). Toda agregação semanal passa por aqui.
 * Datas são avaliadas no fuso da loja (America/Sao_Paulo) para que uma venda às 23h de domingo
 * em SP não caia na semana seguinte por estar em UTC.
 */
export const STORE_TIMEZONE = "America/Sao_Paulo";

/** Componentes (ano, mês, dia) de um instante, no fuso da loja. */
function localParts(date: Date, timeZone = STORE_TIMEZONE) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const [y, m, d] = fmt.format(date).split("-").map(Number);
  return { y, m, d };
}

/** Data civil (sem hora) no formato YYYY-MM-DD. */
export type CivilDate = `${number}-${string}-${string}`;

export function toCivilDate(date: Date, timeZone = STORE_TIMEZONE): CivilDate {
  const { y, m, d } = localParts(date, timeZone);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` as CivilDate;
}

/**
 * Fim do dia civil `YYYY-MM-DD` no fuso da loja (23:59 em São Paulo). Validade do orçamento: o dia digitado vale até o fim
 * dele para o cliente; o campo do painel mostra de volta com `toCivilDate`. Mesma conta de `civilDayBounds` (fonte única do
 * dia da loja), arredondada ao minuto como o #37 grava. Dia que não existe (30/02) vira data inválida — o serviço recusa —,
 * nunca outro dia.
 */
export function endOfStoreDay(civil: string): Date {
  try { return new Date(civilDayBounds(civil).end.getTime() - 59_999); } catch { return new Date(NaN); }
}

/** Dia civil digitado (`AAAA-MM-DD`). */
export const CIVIL_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Validade padrão: FIM do dia civil `days` dias depois de `now`, no fuso da loja (nunca o horário exato do pedido). */
export function endOfStoreDayAfter(days: number, now = new Date()): Date {
  return endOfStoreDay(toCivilDate(new Date(now.getTime() + days * 86_400_000)));
}

/** Segunda-feira da semana que contém `date`, como data civil no fuso da loja. Equivale a `A - WEEKDAY(A,2) + 1` da planilha. */
export function weekStart(date: Date, timeZone = STORE_TIMEZONE): CivilDate {
  const { y, m, d } = localParts(date, timeZone);
  const utcMidnight = Date.UTC(y, m - 1, d);            // dia civil como UTC puro, só para aritmética de dias
  const dow = new Date(utcMidnight).getUTCDay();         // 0=dom … 6=sáb
  const offset = (dow + 6) % 7;                          // seg=0 … dom=6
  const monday = new Date(utcMidnight - offset * 86_400_000);
  return `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, "0")}-${String(monday.getUTCDate()).padStart(2, "0")}` as CivilDate;
}

export function weekStartFromCivil(civil: CivilDate): CivilDate {
  const [y, m, d] = civil.split("-").map(Number);
  return weekStart(new Date(Date.UTC(y, m - 1, d, 12)), "UTC");
}

/** Deslocamento do fuso em `instant`, em minutos (ex.: −180 para Brasília). Lido do próprio fuso — nada fixo em "−03:00". */
function offsetMinutes(instant: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(instant).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(name);
  if (!m) throw new Error(`Fuso sem deslocamento legível: ${name}`);
  return m[1] ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/**
 * Um DIA civil da loja ("YYYY-MM-DD") como intervalo de instantes: `start` = 00:00:00.000 e `end` = 23:59:59.999 no fuso
 * da loja. É o que filtros "De / Até" do painel querem dizer. Texto que não é uma data civil válida (formato, mês 13,
 * 30/02) lança erro: o chamador decide, nunca um intervalo inventado.
 */
export function civilDayBounds(civil: string, timeZone = STORE_TIMEZONE): { start: Date; end: Date } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(civil);
  const [y, mo, d] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [NaN, NaN, NaN];
  const noonUtc = new Date(Date.UTC(y, mo - 1, d, 12));
  if (!m || noonUtc.getUTCFullYear() !== y || noonUtc.getUTCMonth() !== mo - 1 || noonUtc.getUTCDate() !== d) throw new Error(`Data inválida: ${civil}`);
  // meia-noite local: 1ª estimativa com o deslocamento do meio-dia; 2ª com o deslocamento NA estimativa (fuso com horário
  // de verão muda de deslocamento no próprio dia da virada)
  const midnight = (yy: number, mm: number, dd: number) => {
    const naive = Date.UTC(yy, mm - 1, dd);
    const guess = naive - offsetMinutes(new Date(naive + 12 * 3_600_000), timeZone) * 60_000;
    return new Date(naive - offsetMinutes(new Date(guess), timeZone) * 60_000);
  };
  const start = midnight(y, mo, d);
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  return { start, end: new Date(midnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()).getTime() - 1) };
}
