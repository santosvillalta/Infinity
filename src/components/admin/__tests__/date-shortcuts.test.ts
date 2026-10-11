import { describe, expect, it } from "vitest";
import { dateShortcuts, periodHref } from "../date-shortcuts";
import { toCivilDate } from "@/lib/dates";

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

/**
 * Item 2 da prévia de UI/UX — atalhos na lista de pedidos: o link com período é montado num lugar só (`periodHref`), mantém os
 * outros filtros da tela e é o mesmo que o Financeiro já usava (#41).
 */
describe("periodHref: link com período mantendo os outros filtros", () => {
  it("período primeiro, depois os filtros da tela (vazios ficam de fora)", () => {
    expect(periodHref("/admin/pedidos", { from: "2026-10-01", to: "2026-10-11" }, { q: "ana", status: "paid", estorno: undefined, page: "" }))
      .toBe("/admin/pedidos?from=2026-10-01&to=2026-10-11&q=ana&status=paid");
  });
  it("sem período (Todo o período): só os filtros; sem nada: o caminho puro", () => {
    expect(periodHref("/admin/pedidos", null, { status: "paid" })).toBe("/admin/pedidos?status=paid");
    expect(periodHref("/admin/pedidos", null, {})).toBe("/admin/pedidos");
  });
  it("só De ou só Até: leva o que houver (paginação)", () => {
    expect(periodHref("/admin/pedidos", { from: "2026-10-01", to: undefined }, { page: "2" })).toBe("/admin/pedidos?from=2026-10-01&page=2");
  });
  it("busca com espaço e & é codificada (nunca vira outro parâmetro)", () => {
    expect(periodHref("/admin/pedidos", null, { q: "ana & bia" })).toBe("/admin/pedidos?q=ana+%26+bia");
  });
  it("Financeiro: o mesmo link de antes (from, to, channel, g)", () => {
    expect(periodHref("/admin/financeiro", { from: "2026-10-05", to: "2026-10-11" }, { channel: "all", g: "day" }))
      .toBe("/admin/financeiro?from=2026-10-05&to=2026-10-11&channel=all&g=day");
  });
  it("o 'hoje' dos atalhos é o dia da loja (toCivilDate), em qualquer hora", () => {
    for (const now of ["2026-10-11T02:59:00Z", "2026-10-11T03:00:00Z", "2026-10-11T23:59:00Z"]) {
      expect(dateShortcuts(new Date(now))[0]).toMatchObject({ key: "hoje", from: toCivilDate(new Date(now)), to: toCivilDate(new Date(now)) });
    }
  });
});
