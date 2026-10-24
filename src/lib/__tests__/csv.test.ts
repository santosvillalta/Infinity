import { describe, expect, it } from "vitest";
import { decodeCsvBytes, neutralizeFormula, parseCsv, stripFormulaGuard, toCsv, CSV_LIMITS } from "../csv";
import { ValidationError } from "../errors";

const small = { ...CSV_LIMITS, maxRows: 3, maxColumns: 4, maxCell: 10, maxBytes: 50 };

describe("CSV — leitura", () => {
  it("separador `;` (Excel em português) e `,`, escolhido pelo cabeçalho", () => {
    expect(parseCsv("a;b\n1;2").separator).toBe(";");
    expect(parseCsv("a,b\n1,2").separator).toBe(",");
    const r = parseCsv("sku;preco\nX-1;89,90");
    expect(r.header).toEqual(["sku", "preco"]);
    expect(r.records).toEqual([{ line: 2, cells: ["X-1", "89,90"] }]);
  });
  it("aspas, aspas dobradas, separador e quebra de linha dentro de aspas; CRLF", () => {
    const r = parseCsv("a;b;c\r\n\"x;y\";\"diz \"\"oi\"\"\";\"linha 1\nlinha 2\"\r\nz;;w\r\n");
    expect(r.records[0].cells).toEqual(["x;y", "diz \"oi\"", "linha 1\nlinha 2"]);
    expect(r.records[1]).toEqual({ line: 3, cells: ["z", "", "w"] });
  });
  it("pula linha em branco sem mudar a numeração do Excel; BOM no início", () => {
    const r = parseCsv("﻿a;b\n1;2\n;\n\n3;4");
    expect(r.header).toEqual(["a", "b"]);
    expect(r.records.map((x) => x.line)).toEqual([2, 5]);
  });
  // autorrevisão Opus (A2): "12,50" sem aspas num arquivo separado por vírgula empurra os valores para a coluna do lado
  it("linha com MAIS células que o cabeçalho é recusada (vírgula decimal sem aspas); com menos, as que faltam ficam vazias", () => {
    expect(() => parseCsv("sku,preco\nX-1,12,50")).toThrow(/Linha 2 tem 3 colunas.*2/);
    expect(parseCsv("a;b;c\n1").records[0].cells).toEqual(["1"]);
  });
  it("recusa arquivo vazio e aspas sem fechar", () => {
    expect(() => parseCsv("")).toThrow(/vazio/);
    expect(() => parseCsv("a;b\n\"aberta;2")).toThrow(/aspas/);
  });
  it("limites: linhas, colunas e célula — recusa antes de seguir lendo", () => {
    expect(() => parseCsv("a\n1\n2\n3\n4", small)).toThrow(/3 linhas/);
    expect(() => parseCsv("a;b;c;d;e\n1", small)).toThrow(/colunas/);
    expect(() => parseCsv("a\n12345678901", small)).toThrow(/caracteres/);
    expect(() => decodeCsvBytes(new Uint8Array(51), small)).toThrow(ValidationError);
  });
  it("texto em UTF-8 (com BOM) e em Windows-1252 (CSV do Excel em português) lê os acentos igual", () => {
    const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("nome\nLâmpada ção")]);
    expect(decodeCsvBytes(utf8)).toBe("nome\nLâmpada ção");
    const cp1252 = new Uint8Array([0x6e, 0x6f, 0x6d, 0x65, 0x0a, 0x4c, 0xe2, 0x6d, 0x70, 0x61, 0x64, 0x61, 0x20, 0xe7, 0xe3, 0x6f]);
    expect(decodeCsvBytes(cp1252)).toBe("nome\nLâmpada ção");
  });
  it("entrada longa e maliciosa termina rápido (sem regex com retrocesso — V-52)", () => {
    const t0 = Date.now();
    expect(() => parseCsv(`a\n"${"\"\"".repeat(200_000)}`, { ...CSV_LIMITS, maxCell: 1_000_000 })).toThrow(/aspas/);
    expect(parseCsv(`a;b\n${"x;\"y;z\"\n".repeat(1_500)}`).records).toHaveLength(1_500);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
});

describe("CSV — escrita para o Excel (injeção de fórmula)", () => {
  it("texto que começa com = + - @ tab ou retorno sai com apóstrofo; número puro não", () => {
    for (const s of ["=1+1", "+55 11 9999", "-x", "@SOMA(A1)", "\tcmd", "\rcmd", "=HYPERLINK(\"http://x\")"]) expect(neutralizeFormula(s), s).toBe(`'${s}`);
    for (const s of ["-5", "1.234,56", "-0,99", "abc", "Lâmpada =x"]) expect(neutralizeFormula(s), s).toBe(s);
  });
  it("toCsv: BOM, `;`, CRLF, aspas quando preciso; ida e volta devolve o mesmo texto", () => {
    const out = toCsv([["sku", "nome"], ["X-1", "=1+1"], ["X-2", "a;b \"c\""], ["X-3", null], ["X-4", 12]]);
    expect(out.startsWith("﻿sku;nome\r\n")).toBe(true);
    expect(out).toContain("X-1;\"'=1+1\"\r\n");
    const back = parseCsv(out);
    expect(back.records.map((r) => r.cells.map(stripFormulaGuard))).toEqual([["X-1", "=1+1"], ["X-2", "a;b \"c\""], ["X-3", ""], ["X-4", "12"]]);
  });
  it("stripFormulaGuard só tira o apóstrofo que a exportação pôs", () => {
    expect(stripFormulaGuard("'=x")).toBe("=x");
    expect(stripFormulaGuard("'abc")).toBe("'abc");
    expect(stripFormulaGuard("abc")).toBe("abc");
  });
});
