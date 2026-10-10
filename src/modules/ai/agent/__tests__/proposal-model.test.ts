import { describe, expect, it } from "vitest";
import { bindDiscount, bindMargin, bindPeriod, bindQuantity, bindSku, bindSkuList, bindText, canonicalJson, dateToLocal, discountCandidates, explicitDateTimes, fmtDuration, fmtStore, hasRelativePeriod, isValidLocal, localToDate, marginCandidates, proposalFingerprint, quantityCandidates, skuCandidates } from "../proposal-model";

describe("Bloco 1 — vinculação dos argumentos à operação ATUAL (revisão 2 do PR #19)", () => {
  it("quantidade: frase da operação manda; número contextual, negado ou de exemplo não conta", () => {
    expect([...quantityCandidates("O fornecedor enviou 100 unidades. Adicione somente 10 unidades do SKU RCV-DH7508 ao estoque, motivo: compra.")]).toEqual([10]);
    expect([...quantityCandidates("Adicione 10 unidades, não 100, do SKU RCV-DH7508")]).toEqual([10]);
    expect([...quantityCandidates("Quero dar entrada do SKU RCV-DH7508 (por exemplo 100 unidades)")]).toEqual([]);
    expect([...quantityCandidates("Adicione 1.000 unidades do SKU PIX-P39-OUT de 12/10/2026 00:00")]).toEqual([1000]);    // SKU e data não viram quantidade
    expect([...quantityCandidates("Adicione 10 ou 20 unidades do SKU X-1")].sort()).toEqual([10, 20]);
    expect(bindQuantity({ current: "Adicione 10 ou 20 unidades do SKU X-1", chain: [] }, 10)).toBe("ambiguous");
  });
  it("histórico só completa o que falta; pergunta atual com valor próprio prevalece", () => {
    const ev = { current: "motivo: compra", chain: ["Adicione 4 unidades do SKU RCV-DH7508 ao estoque"] };
    expect(bindQuantity(ev, 4)).toBe("ok");
    expect(bindQuantity({ current: "na verdade são 6 unidades, motivo: compra", chain: ev.chain }, 4)).toBe("conflict");
    expect(bindQuantity({ current: "motivo: compra", chain: [] }, 4)).toBe("absent");
    expect(bindSku(ev, "RCV-DH7508")).toBe("ok");
    expect(bindSku({ current: "Adicione 3 unidades do SKU RCV-DH7508", chain: [] }, "RCV-MRV412")).toBe("conflict");
    expect(bindText(ev, "compra", /\bmotivo\b/i)).toBe("ok");
    expect(bindText({ current: "motivo: compra", chain: [] }, "devolução", /\bmotivo\b/i)).toBe("conflict");
  });
  it("SKUs, desconto, margem e período", () => {
    expect([...skuCandidates("Crie uma promoção nos SKUs PCB-P39, RCV-DH7508 e PIX-P39-IN")].sort()).toEqual(["PCB-P39", "PIX-P39-IN", "RCV-DH7508"]);
    expect(bindSkuList({ current: "promoção nos SKUs PCB-P39 e RCV-DH7508", chain: [] }, ["PCB-P39"])).toBe("conflict");   // nada retirado em silêncio
    expect([...discountCandidates("Crie uma promoção de 8% com margem mínima de 25%")]).toEqual([8]);
    expect(bindDiscount({ current: "Crie uma promoção de 12% no SKU A-1", chain: [] }, 8)).toBe("conflict");
    expect([...marginCandidates("promoção de 8% com margem mínima de 25%")]).toEqual([25]);
    expect(bindMargin({ current: "promoção de 8%, margem mínima de 25%", chain: [] }, 15)).toBe("conflict");
    expect(bindMargin({ current: "promoção de 8%, margem mínima de 25%", chain: [] }, null)).toBe("conflict");
    expect(bindMargin({ current: "promoção de 8%", chain: [] }, null)).toBe("ok");
    expect(bindMargin({ current: "promoção de 8%", chain: [] }, 20)).toBe("absent");
    const cur = "de 12/10/2026 00:00 até 16/10/2026 23:59";
    expect(bindPeriod({ current: cur, chain: [] }, "2026-10-12T00:00", "2026-10-16T23:59")).toBe("ok");
    expect(bindPeriod({ current: cur, chain: ["de 01/10/2026 00:00 até 05/10/2026 23:59"] }, "2026-10-01T00:00", "2026-10-05T23:59")).toBe("conflict");
  });
});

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
