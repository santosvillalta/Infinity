import { describe, expect, it } from "vitest";
import { brand } from "../brand-text";
import { compareTexts } from "../../scripts/ops/brand-text-proof";

const diff = (a: string, b: string, f = "x.tsx") => { const r = compareTexts(a, b, f); return r.onlyBefore.length + r.onlyAfter.length; };

describe("brand-text-proof: prova de que a troca da marca não mudou nenhum texto", () => {
  it("texto escrito à mão e texto vindo de brand são iguais", () => {
    expect(diff(`const a = "A Infinity atualiza sozinha";`, "const a = `A ${brand.name} atualiza sozinha`;")).toBe(0);
    expect(brand.the).toBe("a Infinity");
    expect(diff(`const a = "Fale com a Infinity agora";`, "const a = `Fale com ${brand.the} agora`;")).toBe(0);
  });
  it("uma vírgula, um espaço ou um acento a mais ou a menos é diferença", () => {
    expect(diff(`const a = "A Infinity atualiza sozinha.";`, "const a = `A ${brand.name} atualiza sozinha`;")).toBe(2);
    expect(diff(`const a = "A Infinity atualiza sozinha";`, "const a = `A ${brand.name} atualiza  sozinha`;")).toBe(2);
    expect(diff(`const a = "Não faça";`, `const a = "Nao faça";`)).toBe(2);
  });
  it("a forma errada de brand (outro artigo) aparece como diferença", () => {
    expect(diff(`const a = "a Infinity não estorna";`, "const a = `${brand.The} não estorna`;")).toBe(2);
    expect(diff(`const a = "a Infinity não estorna";`, "const a = `${brand.the} não estorna`;")).toBe(0);
  });
  it("texto de JSX: quebra de linha e expressão com brand valem como o texto escrito", () => {
    const antes = `export const A = () => <p>A Infinity está verificando <b>agora</b></p>;`;
    const depois = `export const A = () => <p>A {brand.name} está verificando{" "}\n  <b>agora</b></p>;`;
    expect(diff(antes, depois)).toBe(0);
    expect(diff(antes, depois.replace("verificando", "verificano"))).toBeGreaterThan(0);
  });
  it("texto que some ou aparece a mais é diferença; repetição conta", () => {
    expect(diff(`const a = "x"; const b = "y";`, `const a = "x";`)).toBe(1);
    expect(diff(`const a = "x"; const b = "x";`, `const a = "x";`)).toBe(1);
  });
  it("um nome qualquer de variável chamado brand que não é o ajudante não é resolvido", () => {
    expect(diff(`const a = "Infinity";`, "const brandX = { name: 1 }; const a = brandX.name;")).toBeGreaterThan(0);
  });
});
