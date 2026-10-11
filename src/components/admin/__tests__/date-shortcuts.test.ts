import { describe, expect, it } from "vitest";
import { dateShortcuts } from "../date-shortcuts";

const range = (now: string) => Object.fromEntries(dateShortcuts(new Date(now)).map((s) => [s.key, [s.from, s.to]]));

describe("atalhos de data do painel (dias no horário de Brasília)", () => {
  it("hoje, 7 e 30 dias, este mês e mês passado", () => {
    expect(range("2026-10-11T15:00:00Z")).toEqual({
      hoje: ["2026-10-11", "2026-10-11"], "7d": ["2026-10-05", "2026-10-11"], "30d": ["2026-09-12", "2026-10-11"],
      mes: ["2026-10-01", "2026-10-11"], "mes-passado": ["2026-09-01", "2026-09-30"] });
  });

  it("perto da meia-noite vale o dia de Brasília, não o de UTC", () => {
    expect(range("2026-10-01T02:30:00Z").hoje).toEqual(["2026-09-30", "2026-09-30"]);        // 23h30 de 30/09 em Brasília
  });

  it("janeiro: mês passado é dezembro do ano anterior", () => {
    expect(range("2027-01-15T12:00:00Z")["mes-passado"]).toEqual(["2026-12-01", "2026-12-31"]);
  });
});
