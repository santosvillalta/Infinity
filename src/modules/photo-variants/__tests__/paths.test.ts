import path from "node:path";
import { describe, expect, it } from "vitest";
import { isCurrentVersion, originalAndCachePaths, originalContentType, parseWidth, safeOriginalRel } from "../paths";

describe("versão na URL", () => {
  it("só a versão atual (v1) é aceita", () => {
    expect(isCurrentVersion("v1")).toBe(true);
    for (const v of ["", "v2", "V1", "1", "v1 ", "v01", "..", "%76%31"]) expect(isCurrentVersion(v), v).toBe(false);
  });
});

describe("largura pedida", () => {
  it("só inteiros da lista fixa, escritos exatamente", () => {
    for (const w of ["320", "480", "640", "960", "1280"]) expect(parseWidth(w)).toBe(Number(w));
  });
  it("qualquer outra coisa é recusada", () => {
    for (const w of ["", "0", "100", "481", "2000", "99999", "0480", "480.0", "+480", " 480", "480 ", "-480", "abc", "480px", "1e3", "NaN", "%34%38%30", "4８0"]) expect(parseWidth(w), w).toBeNull();
  });
});

describe("caminho do original — só products/<pasta>/<arquivo> de imagem", () => {
  const ok = ["products", "0b6f2c1e-2a7e-4c8f-9a52-1f2f3a4b5c6d", "a02b2b5a-ff62-48ca-93b8-5fd5c926fc49.png"];
  it("aceita o formato do upload", () => {
    expect(safeOriginalRel(ok)).toBe(ok.join("/"));
    for (const ext of ["png", "jpg", "jpeg", "webp", "PNG", "JpG"]) expect(safeOriginalRel(["products", "abc", `foto.${ext}`]), ext).not.toBeNull();
  });
  const bad: Array<[string, string[]]> = [
    ["travessia ..", ["products", "..", "x.png"]],
    ["travessia no meio", ["products", "abc", "..", "x.png"]],
    ["%2e%2e (literal: o Next já decodificou uma vez; sobra o %)", ["products", "%2e%2e", "x.png"]],
    ["..%2f", ["products", "..%2f", "x.png"]],
    ["barra invertida", ["products", "abc\\..\\x.png"]],
    ["barra invertida num segmento", ["products", "abc", "..\\x.png"]],
    ["barra invertida só", ["products", "abc", "a\\b.png"]],
    ["caminho absoluto", ["/etc/passwd"]],
    ["caminho absoluto no 2º", ["products", "/etc", "passwd.png"]],
    ["letra de unidade do Windows", ["products", "C:", "x.png"]],
    ["NUL", ["products", "abc", "x.png\0.svg"]],
    ["pasta de variantes (variante de variante)", ["_variantes", "480", "products", "abc", "x.png.webp"]],
    ["segmento começando com _", ["products", "_variantes", "x.png"]],
    ["segmento começando com ponto", ["products", ".oculto", "x.png"]],
    ["arquivo oculto", ["products", "abc", ".x.png"]],
    ["fora de products/", ["portfolio", "abc", "x.png"]],
    ["profundidade a mais", ["products", "abc", "def", "x.png"]],
    ["profundidade a menos", ["products", "x.png"]],
    ["vazio", []],
    ["segmento vazio", ["products", "", "x.png"]],
    ["extensão falsa .svg", ["products", "abc", "x.svg"]],
    ["extensão falsa dupla", ["products", "abc", "x.png.svg"]],
    ["sem extensão", ["products", "abc", "x"]],
    ["extensão perigosa", ["products", "abc", "x.html"]],
    ["espaço", ["products", "abc", "meu arquivo.png"]],
    ["dois pontos seguidos no nome", ["products", "abc", "a..b.png"]],
    ["nome enorme", ["products", "abc", `${"a".repeat(300)}.png`]],
    ["unicode", ["products", "abc", "foto\u202e.png"]],
  ];
  for (const [name, parts] of bad) it(`recusa: ${name}`, () => expect(safeOriginalRel(parts)).toBeNull());
});

describe("caminhos resolvidos", () => {
  const root = path.resolve("/tmp/uploads-teste");
  it("original dentro da raiz e cache dentro de _variantes/<largura>, com a extensão do original no nome", () => {
    const r = originalAndCachePaths(root, "products/p1/a.png", 480)!;
    expect(r.original).toBe(path.join(root, "products", "p1", "a.png"));
    expect(r.cache).toBe(path.join(root, "_variantes", "v1", "480", "products", "p1", "a.png.webp"));
    expect(originalAndCachePaths(root, "products/p1/a.jpg", 480)!.cache).not.toBe(r.cache);   // a.png e a.jpg não colidem
  });
  it("nunca lê 'original' de dentro da pasta de variantes", () => {
    expect(originalAndCachePaths(root, "_variantes/480/products/p1/a.png.webp", 320)).toBeNull();
  });
  it("tipo de resposta do original vem da extensão", () => {
    expect(originalContentType("products/p/a.PNG")).toBe("image/png");
    expect(originalContentType("products/p/a.jpeg")).toBe("image/jpeg");
    expect(originalContentType("products/p/a.webp")).toBe("image/webp");
  });
});
