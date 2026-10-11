import { describe, expect, it } from "vitest";
import { weekStart, weekStartFromCivil, toCivilDate, civilDayBounds, endOfStoreDay } from "../dates";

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

describe("ida e volta: o dia exibido no campo é o mesmo dia salvo (revisão do #42)", () => {
  it("Financeiro: “Até 11/10” (23:59:59.999 de Brasília) volta ao campo como 11/10, não 12/10", () => {
    expect(toCivilDate(civilDayBounds("2026-10-11").end)).toBe("2026-10-11");
    expect(toCivilDate(civilDayBounds("2026-10-11").start)).toBe("2026-10-11");
  });
  it("orçamento: “Válido até 20/10” gravado como 20/10 23:59 de Brasília volta ao campo como 20/10", () => {
    expect(toCivilDate(new Date("2026-10-20T23:59:00-03:00"))).toBe("2026-10-20");
  });
});

describe("civilDayBounds em fuso com horário de verão (revisão do #42)", () => {
  it("o início é a meia-noite LOCAL mesmo no dia da virada", () => {
    expect(civilDayBounds("2026-03-08", "America/New_York").start.toISOString()).toBe("2026-03-08T05:00:00.000Z");   // EST (−5) à meia-noite
    expect(civilDayBounds("2026-11-01", "America/New_York").start.toISOString()).toBe("2026-11-01T04:00:00.000Z");   // EDT (−4) à meia-noite
    expect(civilDayBounds("2026-03-08", "America/New_York").end.toISOString()).toBe("2026-03-09T03:59:59.999Z");     // já em EDT
  });
});

describe("endOfStoreDay (validade do orçamento, #37) usa a mesma conta de civilDayBounds", () => {
  it("mesmo instante gravado pelo #37: 23:59 do dia em São Paulo, 1 minuto antes do fim do dia", () => {
    for (const day of ["2026-10-16", "2026-12-31", "2027-01-01", "2028-02-29"]) {
      expect(endOfStoreDay(day).toISOString()).toBe(new Date(`${day}T23:59:00-03:00`).toISOString());
      expect(endOfStoreDay(day).getTime()).toBe(civilDayBounds(day).end.getTime() - 59_999);
    }
  });
  it("dia que não existe não vira outro dia em silêncio (30/02 virava 02/03): data inválida, recusada na gravação", () => {
    for (const bad of ["2026-02-30", "2026-02-31", "2026-13-01", "16/10/2026"]) expect(Number.isNaN(endOfStoreDay(bad).getTime())).toBe(true);
  });
});
