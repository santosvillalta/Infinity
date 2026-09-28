import { describe, expect, it } from "vitest";
import { canonicalCode, damerau, foldText, modelTokens, normalizeQuery, pitchOfToken, searchText } from "../normalize";
import { sanitizeQueryForAnalytics, validGtin } from "../sanitize";

describe("normalização segura", () => {
  it("acentos, caixa, espaços, hífen, underline, pontuação e Unicode estranho", () => {
    expect(searchText("MÓDULO   P3.9")).toBe(searchText("modulo p3.9"));
    expect(foldText("Placa_Receptora—Novastar!!")).toBe("placa receptora novastar");
    expect(foldText("ｍｏｄｕｌｏ")).toBe("modulo");                                  // largura total (NFKD)
    expect(foldText("a\u0000b​c")).toBe("a b c");                             // controle / invisível
    expect(foldText(" ".repeat(5000) + "x")).toBe("x");
  });
  it("pitch contextual: P3.9 = P39 = p3 9 = p 3.9 = p3,9; P10 continua 10; fora do padrão 3.9 ≠ 39", () => {
    for (const v of ["P3.9", "P39", "p3 9", "p 3.9", "p3,9", "pixel p3.9", "módulo p39"]) expect(normalizeQuery(v).pitch, v).toBe(3.9);
    expect(normalizeQuery("P10").pitch).toBe(10);
    expect(normalizeQuery("P2.5").pitch).toBe(2.5);
    expect(searchText("3.9")).toBe("3.9"); expect(searchText("39")).toBe("39");            // sem o "p", nada muda
    expect(searchText("3.9")).not.toBe(searchText("39"));
    expect(pitchOfToken("p39")).toBeNull();                                              // token cru não é pitch: só após normalizar
    expect(normalizeQuery("cabo 39").pitch).toBeNull();
  });
  it("códigos: forma canônica e detecção", () => {
    expect(canonicalCode("mrv 208")).toBe("MRV208"); expect(canonicalCode("MRV-208-N")).toBe("MRV208N");
    for (const c of ["MRV208", "mrv 208", "DH7508", "RCV-DH7508", "7891234567895"]) expect(normalizeQuery(c).codeLike, c).toBe(true);
    for (const c of ["receiver", "placa receptora", "P3.9", "P39", "DH"]) expect(normalizeQuery(c).codeLike, c).toBe(false);
    expect(modelTokens("Receiving card Novastar MRV208-N")).toContain("MRV208N");
    expect(modelTokens("RCV-DH7508")).toEqual(expect.arrayContaining(["DH7508"]));
    expect(modelTokens("Pixel LED P3.9")).toEqual([]);                                   // pitch não é modelo
  });
  it("frase de problema vira sinal de manutenção, não nome de produto", () => {
    for (const p of ["meu painel está apagado", "painel molhou", "metade do painel não acende"]) expect(normalizeQuery(p).problemLike, p).toBe(true);
    expect(normalizeQuery("placa receptora").problemLike).toBe(false);
  });
  it("Damerau conta transposição como 1", () => {
    expect(damerau("MRV280", "MRV208")).toBe(1); expect(damerau("MRV208", "MRV208")).toBe(0); expect(damerau("DH7508", "MRV208")).toBeGreaterThan(2);
  });
  it("entradas hostis não quebram", () => {
    for (const s of ["", "   ", "<script>alert(1)</script>", "'; DROP TABLE products; --", "%%%___", "\u0000\u0001", "𝔪𝔯𝔳208", "x".repeat(10_000)]) {
      const q = normalizeQuery(s);
      expect(q.display.length).toBeLessThanOrEqual(80);
      expect(q.normalized).not.toMatch(/[<>;%]/);
    }
  });
});

describe("consulta para analytics: PII fora, códigos técnicos dentro", () => {
  it("redige e-mail, telefone, CPF/CNPJ, URL e números longos", () => {
    expect(sanitizeQueryForAnalytics("fulano@gmail.com receiver")).toEqual({ query: "[email] receiver", redacted: true });
    expect(sanitizeQueryForAnalytics("(11) 98888-7777").query).toBe("[telefone]");
    expect(sanitizeQueryForAnalytics("+55 11 98888 7777 placa").query).toBe("[telefone] placa");
    expect(sanitizeQueryForAnalytics("123.456.789-09").query).toBe("[documento]");
    expect(sanitizeQueryForAnalytics("12.345.678/0001-90").query).toBe("[documento]");
    expect(sanitizeQueryForAnalytics("12345678909").query).toMatch(/^\[(telefone|numero)\]$/);   // CPF sem máscara: redigido
    expect(sanitizeQueryForAnalytics("https://x.com/a?b=c").query).toBe("[link]");
    expect(sanitizeQueryForAnalytics("pedido 1234567890123456").query).toBe("pedido [numero]");   // 16 dígitos: não é GTIN
    expect(sanitizeQueryForAnalytics("123456789012").query).toBe("123456789012");                   // GTIN-12 válido fica
  });
  it("mantém MRV208, DH7508, P3.9, GTIN válido, número curto e a palavra 'telefone' digitada", () => {
    for (const [q, out] of [["MRV208", "mrv208"], ["DH7508", "dh7508"], ["P3.9", "p3.9"], ["P39", "p3.9"], ["pedido 1042", "pedido 1042"], ["cabo de telefone", "cabo de telefone"]] as const)
      expect(sanitizeQueryForAnalytics(q), q).toEqual({ query: out, redacted: false });
    expect(validGtin("7891234567895")).toBe(true);
    expect(sanitizeQueryForAnalytics("7891234567895").query).toBe("7891234567895");
  });
  it("limita tamanho e remove controle", () => {
    expect(sanitizeQueryForAnalytics("a".repeat(500)).query.length).toBeLessThanOrEqual(80);
    expect(sanitizeQueryForAnalytics("abc\u0000def").query).toBe("abc def");
  });
});
