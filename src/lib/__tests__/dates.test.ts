import { describe, expect, it } from "vitest";
import { weekStart, weekStartFromCivil, toCivilDate, civilDayBounds } from "../dates";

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

describe("civilDayBounds — um dia civil da loja (Brasília) como intervalo de instantes", () => {
  it("começa às 00:00 e termina às 23:59:59.999 de Brasília (UTC−3), não à meia-noite UTC", () => {
    const { start, end } = civilDayBounds("2026-10-11");
    expect(start.toISOString()).toBe("2026-10-11T03:00:00.000Z");
    expect(end.toISOString()).toBe("2026-10-12T02:59:59.999Z");
  });
  it("virada de mês e de ano", () => {
    expect(civilDayBounds("2026-12-31").end.toISOString()).toBe("2027-01-01T02:59:59.999Z");
    expect(civilDayBounds("2027-01-01").start.toISOString()).toBe("2027-01-01T03:00:00.000Z");
  });
  it("texto que não é data civil válida → erro (o chamador decide; nunca um intervalo inventado)", () => {
    for (const bad of ["", "2026-13-01", "2026-02-30", "11/10/2026", "2026-10-11T00:00"]) expect(() => civilDayBounds(bad)).toThrow();
  });
});
