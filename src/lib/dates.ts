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
 * Fim do dia civil `YYYY-MM-DD` no fuso da loja (23:59 em São Paulo, -03:00 — sem horário de verão desde 2019). Validade do
 * orçamento: o dia digitado vale até o fim dele para o cliente; o campo do painel mostra de volta com `toCivilDate`.
 */
export function endOfStoreDay(civil: string): Date {
  return new Date(`${civil}T23:59:00-03:00`);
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
