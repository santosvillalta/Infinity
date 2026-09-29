/**
 * Relógio das fixtures de ANALYTICS do E2E (26C.3 — correção da fixture temporal da 26C.2). Funções puras, testadas em
 * tests/scripts/analytics-clock.test.ts contra o `resolveRange` REAL do produto.
 *
 * Problema: o importador do Mercado Livre grava cada venda às 12:00 (-03:00) da data do CSV (regra de produção, mantida).
 * Com a data de "hoje", entre 00:00 e 12:00 de São Paulo a venda ficava no FUTURO e fora de "Este ano" (período termina
 * em `now`); em 1º de janeiro de manhã não existe NENHUMA data de CSV que caia no passado E no ano corrente.
 * Solução: (1) o teste do IMPORTADOR usa uma data sempre no passado (`pastImportDate`); (2) os testes de ANALYTICS alinham
 * só as vendas fictícias para `yearSafeTimestamp(now)` = max(início do ano em SP, now − margem): sempre no ano corrente,
 * nunca no futuro, em qualquer dia e horário.
 */

/** America/Sao_Paulo: UTC−3 fixo (sem horário de verão desde 2019) — o MESMO deslocamento do `insights.service`. */
export const SP_OFFSET_MS = 3 * 3_600_000;
/** Folga para "agora": o registro nasce um pouco antes do instante do alinhamento. */
export const SAFE_MARGIN_MS = 60_000;
/** Perto da virada do ano o alinhamento espera o ano novo (o teste não pode começar num ano e ler no outro). */
export const YEAR_TURN_GUARD_MS = 120_000;

const spLocal = (now: Date) => new Date(now.getTime() - SP_OFFSET_MS);

/** 00:00 de 1º de janeiro (ano corrente em São Paulo), como instante UTC. */
export function startOfYearSP(now: Date): Date {
  return new Date(Date.UTC(spLocal(now).getUTCFullYear(), 0, 1) + SP_OFFSET_MS);
}

/** Instante seguro para uma venda de "Este ano": ≥ início do ano em SP e ≤ agora (nunca no futuro). */
export function yearSafeTimestamp(now: Date): Date {
  return new Date(Math.max(startOfYearSP(now).getTime(), now.getTime() - SAFE_MARGIN_MS));
}

/** Milissegundos até a próxima virada de ano em São Paulo. */
export function msUntilNextYearSP(now: Date): number {
  return Date.UTC(spLocal(now).getUTCFullYear() + 1, 0, 1) + SP_OFFSET_MS - now.getTime();
}

/** Data (AAAA-MM-DD, dia de SP) para o CSV do importador: sempre no passado — 12:00 desse dia nunca é futuro. */
export function pastImportDate(now: Date): string {
  return spLocal(new Date(now.getTime() - 36 * 3_600_000)).toISOString().slice(0, 10);
}
