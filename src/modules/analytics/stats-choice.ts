/**
 * ESCOLHA DE ESTATÍSTICA do visitante (LGPD parte 1 — docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §12, D-7).
 * Um cookie próprio, sem identificador de pessoa: só guarda a escolha. `off` = "Recusar estatística"; `seen` = "Entendi" (a faixa não volta).
 * Qualquer outro valor vale como "sem escolha". Funções puras (sem Next, sem banco): a coleta (`collect.ts`) e o layout leem por aqui.
 */
export const STATS_COOKIE = "infinity_stats";
export const STATS_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 3600;
export type StatsChoice = "off" | "seen" | null;

/** Valor do cookie → escolha. Só os dois valores da lista valem; qualquer outro é "sem escolha". */
export function parseStatsChoice(value: string | null | undefined): StatsChoice {
  return value === "off" || value === "seen" ? value : null;
}

/** Lê a escolha no cabeçalho `Cookie`. Só aceita os dois valores da lista, com o nome inteiro (nome parecido não vale). */
export function statsChoiceFromCookieHeader(cookieHeader: string | null | undefined): StatsChoice {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== STATS_COOKIE) continue;
    return parseStatsChoice(part.slice(eq + 1).trim());   // 1º cookie com o nome vale; valor fora da lista = sem escolha
  }
  return null;
}
