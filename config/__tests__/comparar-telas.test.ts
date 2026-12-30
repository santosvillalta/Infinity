/** Comparação de fotos de telas: o arquivo faltando ou vazio falha, e linha repetida ou fora de ordem é percebida. */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compararFotos, lerFoto, type Foto } from "../../tests/e2e/helpers/comparar-telas";

const foto = (text: string[], html = "h1"): Foto => ({ "tela": { text, html } });
const tmp = () => mkdtempSync(path.join(tmpdir(), "telas-"));

describe("lerFoto — arquivo de comparação", () => {
  it("falha se não existir, estiver vazio, não for JSON ou não tiver tela", () => {
    const d = tmp();
    expect(() => lerFoto(path.join(d, "nao-existe.json"))).toThrow(/não existe/);
    writeFileSync(path.join(d, "vazio.json"), "  \n");
    expect(() => lerFoto(path.join(d, "vazio.json"))).toThrow(/vazio/);
    writeFileSync(path.join(d, "ruim.json"), "{ nao e json");
    expect(() => lerFoto(path.join(d, "ruim.json"))).toThrow(/não é JSON/);
    writeFileSync(path.join(d, "sem-tela.json"), "{}");
    expect(() => lerFoto(path.join(d, "sem-tela.json"))).toThrow(/sem nenhuma tela/);
  });
  it("lê uma foto válida", () => {
    const d = tmp(); writeFileSync(path.join(d, "ok.json"), JSON.stringify(foto(["a"])));
    expect(Object.keys(lerFoto(path.join(d, "ok.json")))).toEqual(["tela"]);
  });
});

describe("compararFotos", () => {
  it("igual: nenhuma diferença", () => expect(compararFotos(foto(["a", "b", "a"]), foto(["a", "b", "a"]))).toEqual([]));
  it("percebe linha repetida a mais e a menos", () => {
    expect(compararFotos(foto(["a", "b"]), foto(["a", "b", "b"]))[0]).toMatch(/«b» aparecia 1 vez\(es\) e agora 2/);
    expect(compararFotos(foto(["a", "b", "b"]), foto(["a", "b"]))[0]).toMatch(/«b» aparecia 2 vezes e agora 1/);
  });
  it("percebe linha fora de ordem (mesmas linhas)", () => {
    const r = compararFotos(foto(["a", "b", "c"]), foto(["a", "c", "b"]));
    expect(r).toHaveLength(1); expect(r[0]).toMatch(/ordem diferente \(primeira diferença na linha 2/);
  });
  it("sumiu, novo, HTML diferente e tela não fotografada", () => {
    expect(compararFotos(foto(["a", "b"]), foto(["a"]))).toEqual(["tela: sumiu «b»"]);
    expect(compararFotos(foto(["a"]), foto(["a", "z"]))).toEqual(["tela: novo «z»"]);
    expect(compararFotos(foto(["a"], "h1"), foto(["a"], "h2"))).toEqual(["tela: texto igual, HTML diferente"]);
    expect(compararFotos(foto(["a"]), {})).toEqual(["tela: tela não fotografada agora"]);
    expect(compararFotos(foto(["a"]), {}, { parcial: true })).toEqual([]);
  });
});
