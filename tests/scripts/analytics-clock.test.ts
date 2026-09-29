/**
 * Relógio das fixtures de analytics do E2E — prova em QUALQUER dia/horário, contra a definição REAL de "Este ano" do
 * produto (`resolveRange({ periodo: "ano" })`), sem depender do horário em que o CI começou:
 *   - a venda alinhada pertence a "Este ano" e nunca está no futuro;
 *   - a data do CSV do importador (gravada 12:00 de SP pela regra de produção) nunca cai no futuro.
 * Caso do CI vermelho do PR #2: 2026-09-29T03:05Z (00:05 em SP).
 */
import { describe, expect, it } from "vitest";
import { resolveRange } from "@/modules/insights/insights.service";
import { msUntilNextYearSP, pastImportDate, SAFE_MARGIN_MS, startOfYearSP, YEAR_TURN_GUARD_MS, yearSafeTimestamp } from "../../scripts/e2e/analytics-clock";

const importerNoon = (date: string) => new Date(`${date}T12:00:00-03:00`);   // o que o importador grava (imports.service.ts)
const spDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const spYear = (d: Date) => Number(spDate(d).slice(0, 4));

const CASES: [string, string][] = [
  ["1º de janeiro 00:00:30 em SP (antes da margem)", "2027-01-01T03:00:30Z"],
  ["1º de janeiro 00:01 em SP", "2027-01-01T03:01:00Z"],
  ["1º de janeiro antes do meio-dia (09:00 SP)", "2027-01-01T12:00:00Z"],
  ["1º de janeiro depois do meio-dia (15:00 SP)", "2027-01-01T18:00:00Z"],
  ["dia comum antes do meio-dia — o CI vermelho (00:05 SP)", "2026-09-29T03:05:00Z"],
  ["dia comum antes do meio-dia (11:59 SP)", "2026-09-29T14:59:00Z"],
  ["dia comum depois do meio-dia (15:30 SP)", "2026-09-29T18:30:00Z"],
  ["31 de dezembro 12:00 SP", "2026-12-31T15:00:00Z"],
  ["31 de dezembro 23:59 SP (já é 1º de janeiro em UTC)", "2027-01-01T02:59:00Z"],
  ["virada UTC: 29/09 em UTC, ainda 28/09 em SP", "2026-09-29T02:30:00Z"],
  ["virada UTC: 01/01 em UTC, ainda 31/12 em SP", "2027-01-01T01:00:00Z"],
  ["29 de fevereiro (ano bissexto) 06:00 SP", "2028-02-29T09:00:00Z"],
];

describe.each(CASES)("%s", (_name, iso) => {
  const now = new Date(iso);
  it("venda de analytics alinhada: dentro de 'Este ano' (definição do produto) e nunca no futuro", () => {
    const ts = yearSafeTimestamp(now);
    const ano = resolveRange({ periodo: "ano" } as never, now);
    expect(ts.getTime()).toBeLessThanOrEqual(now.getTime());
    expect(ts.getTime()).toBeGreaterThanOrEqual(ano.from.getTime());
    expect(ts.getTime()).toBeLessThanOrEqual(ano.to.getTime());
    expect(spYear(ts)).toBe(spYear(now));
    expect(startOfYearSP(now).getTime()).toBe(ano.from.getTime());                       // mesmo início de ano do produto
    expect(now.getTime() - ts.getTime()).toBeLessThanOrEqual(SAFE_MARGIN_MS);
  });
  it("continua dentro de 'Este ano' quando a TELA é lida depois (até a próxima virada), sem depender do início do CI", () => {
    const ts = yearSafeTimestamp(now);
    for (const later of [1_000, 60_000, 10 * 60_000, 3_600_000]) {
      const read = new Date(now.getTime() + later);
      if (spYear(read) !== spYear(now)) continue;                                        // atravessar o ano é tratado pela espera (abaixo)
      const ano = resolveRange({ periodo: "ano" } as never, read);
      expect(ts >= ano.from && ts <= ano.to, `lido ${later} ms depois`).toBe(true);
    }
  });
  it("CSV do importador: data sempre no passado — 12:00 de SP desse dia nunca é futuro", () => {
    const d = pastImportDate(now);
    expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(importerNoon(d).getTime()).toBeLessThan(now.getTime());
    expect(d < spDate(now)).toBe(true);
  });
});

describe("virada do ano", () => {
  it("a menos de 2 min do ano novo em SP o alinhamento espera; depois disso, venda e leitura ficam no MESMO ano", () => {
    const quase = new Date("2027-01-01T02:59:30Z");                                    // 31/12 23:59:30 em SP
    const espera = msUntilNextYearSP(quase);
    expect(espera).toBe(30_000);
    expect(espera).toBeLessThan(YEAR_TURN_GUARD_MS);
    const depois = new Date(quase.getTime() + espera + 1_000);                          // o que a fixture faz
    const ts = yearSafeTimestamp(depois);
    expect(spYear(ts)).toBe(2027);
    const ano = resolveRange({ periodo: "ano" } as never, new Date(depois.getTime() + 5 * 60_000));
    expect(ts >= ano.from && ts <= ano.to).toBe(true);
  });
  it("longe da virada não há espera", () => {
    expect(msUntilNextYearSP(new Date("2026-09-29T03:05:00Z"))).toBeGreaterThan(YEAR_TURN_GUARD_MS);
  });
});

describe("regressão: o que falhava com a data de 'hoje' no CSV", () => {
  it("00:05 em SP: 12:00 de 'hoje' estava no FUTURO e fora de 'Este ano'", () => {
    const now = new Date("2026-09-29T03:05:00Z");
    const antigo = importerNoon(spDate(now));
    const ano = resolveRange({ periodo: "ano" } as never, now);
    expect(antigo > ano.to).toBe(true);                                                  // reproduz o CI vermelho
    expect(importerNoon(pastImportDate(now)) <= ano.to).toBe(true);                       // data do importador agora é passado
  });
});
