/**
 * Validade do orçamento (pedido da coordenação na revisão do PR #37): o painel grava o dia digitado como o FIM desse dia no
 * fuso da loja e o campo "Válido até" tem de mostrar o MESMO dia. Antes, o campo mostrava o dia em UTC (16/10 23:59 em São
 * Paulo = 17/10 em UTC): salvar as condições de novo sem mexer avançava a validade um dia, em silêncio.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { endOfStoreDay, toCivilDate } from "../dates";

describe("validade do orçamento: dia digitado ↔ dia mostrado no painel", () => {
  it("ida e volta: o dia salvo é o dia mostrado (fim do dia em São Paulo)", () => {
    for (const day of ["2026-10-16", "2026-12-31", "2027-01-01", "2026-02-28"]) {
      const saved = endOfStoreDay(day);
      expect(toCivilDate(saved)).toBe(day);
      expect(saved.toISOString()).toBe(new Date(`${day}T23:59:00-03:00`).toISOString());
    }
    expect(endOfStoreDay("2026-10-16").toISOString().slice(0, 10)).toBe("2026-10-17");   // por isso o campo não pode usar UTC
  });

  it("o painel lê e grava a validade pelos helpers do fuso da loja", () => {
    const page = readFileSync("src/app/(admin)/admin/orcamentos/[id]/page.tsx", "utf8");
    const actions = readFileSync("src/app/(admin)/admin/orcamentos/actions.ts", "utf8");
    expect(page).toMatch(/defaultValue=\{q\.validUntil \? toCivilDate\(q\.validUntil\) : ""\}/);
    expect(page).not.toMatch(/validUntil\.toISOString\(\)/);
    expect(actions).toMatch(/validUntil: valid \? endOfStoreDay\(valid\) : undefined/);
  });
});
