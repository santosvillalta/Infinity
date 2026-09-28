import { describe, expect, it } from "vitest";
import { weekStart, weekStartFromCivil, toCivilDate } from "../dates";

describe("weekStart — semana começa na segunda-feira (regra da planilha)", () => {
  it("reproduz Semana Ref das 11 linhas da planilha", () => {
    const cases: [string, string][] = [
      ["2026-09-02", "2026-08-31"], ["2026-08-30", "2026-08-24"], ["2026-09-08", "2026-09-07"],
      ["2026-09-09", "2026-09-07"], ["2026-09-10", "2026-09-07"], ["2026-09-11", "2026-09-07"],
    ];
    for (const [d, w] of cases) expect(weekStartFromCivil(d as never)).toBe(w);
  });
  it("segunda é o próprio dia; domingo pertence à semana anterior (não à seguinte)", () => {
    expect(weekStartFromCivil("2026-09-07")).toBe("2026-09-07");
    expect(weekStartFromCivil("2026-09-13")).toBe("2026-09-07");
    expect(weekStartFromCivil("2026-09-14")).toBe("2026-09-14");
  });
  it("usa o fuso da loja: 23h de domingo em SP (02h UTC segunda) ainda é a semana anterior", () => {
    const sundayNightSP = new Date("2026-09-14T02:00:00Z"); // = 2026-09-13 23:00 America/Sao_Paulo
    expect(toCivilDate(sundayNightSP)).toBe("2026-09-13");
    expect(weekStart(sundayNightSP)).toBe("2026-09-07");
  });
});
