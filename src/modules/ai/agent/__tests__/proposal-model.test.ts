import { describe, expect, it } from "vitest";
import { canonicalJson, dateToLocal, explicitDateTimes, fmtDuration, fmtStore, hasRelativePeriod, isValidLocal, localToDate, proposalFingerprint } from "../proposal-model";

describe("Bloco 1 — fingerprint canônico", () => {
  it("a ordem das propriedades não muda a impressão; qualquer mudança de conteúdo muda", () => {
    const a = { tool: "promocao", toolVersion: 1, targets: [{ id: "x", sku: "A" }], params: { percentual: 8, inicio: "2026-10-12T00:00" }, observed: { rows: [[1, 2]], at: "t" } };
    const b = { observed: { at: "t", rows: [[1, 2]] }, params: { inicio: "2026-10-12T00:00", percentual: 8 }, targets: [{ sku: "A", id: "x" }], toolVersion: 1, tool: "promocao" };
    expect(proposalFingerprint(a)).toBe(proposalFingerprint(b));
    expect(proposalFingerprint(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(proposalFingerprint({ ...a, params: { ...a.params, percentual: 9 } })).not.toBe(proposalFingerprint(a));
    expect(proposalFingerprint({ ...a, observed: { ...a.observed, rows: [[1, 3]] } })).not.toBe(proposalFingerprint(a));
    expect(proposalFingerprint({ ...a, toolVersion: 2 })).not.toBe(proposalFingerprint(a));
    // a ordem de um ARRAY é dado (não é reordenada)
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
    expect(canonicalJson({ b: undefined, a: new Date("2026-01-01T00:00:00Z") })).toBe('{"a":"2026-01-01T00:00:00.000Z"}');
  });
});

describe("Bloco 1 — datas explícitas no fuso da loja (America/Sao_Paulo)", () => {
  it("só conta data com dia/mês/ANO + hora; sem ano ou sem hora não conta", () => {
    const s = explicitDateTimes(["promoção de 12/10/2026 00:00 até 16/10/2026 às 23:59", "e 20/10 10:00", "ou 21/10/2026", "fim 01/11/2026 9h", "fim 02/11/2026 18h30"]);
    expect([...s].sort()).toEqual(["2026-10-12T00:00", "2026-10-16T23:59", "2026-11-01T09:00", "2026-11-02T18:30"]);
  });
  it("datas impossíveis não contam (31/02, 24:00, mês 13)", () => {
    expect(explicitDateTimes(["31/02/2027 10:00", "10/10/2026 24:00", "01/13/2026 10:00"]).size).toBe(0);
    expect(isValidLocal("2028-02-29T10:00")).toBe(true);           // bissexto
    expect(isValidLocal("2027-02-29T10:00")).toBe(false);
  });
  it("virada de MÊS e de ANO: datas escritas por extenso são lidas exatamente, sem cálculo", () => {
    expect([...explicitDateTimes(["de 28/02/2027 10:00 até 04/03/2027 23:59"])]).toEqual(["2027-02-28T10:00", "2027-03-04T23:59"]);
    expect([...explicitDateTimes(["de 29/12/2026 00:00 até 02/01/2027 23:59"])]).toEqual(["2026-12-29T00:00", "2027-01-02T23:59"]);
    const from = localToDate("2026-12-29T00:00"); const to = localToDate("2027-01-02T23:59");
    expect(from.toISOString()).toBe("2026-12-29T03:00:00.000Z");      // UTC−3
    expect(fmtStore(to)).toBe("02/01/2027 23:59");
    expect(fmtDuration(from, to)).toBe("4 dias, 23 h e 59 min");
    expect(dateToLocal(localToDate("2027-03-04T23:59"))).toBe("2027-03-04T23:59");
  });
  it("prazos relativos sem regra aprovada são reconhecidos (para pedir esclarecimento)", () => {
    for (const t of ["por cinco dias", "por 5 dias", "até o fim de semana", "até sexta", "a partir de amanhã", "na semana que vem", "nos próximos dias"]) expect(hasRelativePeriod(t)).toBe(true);
    expect(hasRelativePeriod("de 12/10/2026 00:00 até 16/10/2026 23:59")).toBe(false);
  });
});
