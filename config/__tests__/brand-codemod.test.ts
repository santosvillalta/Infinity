/** Troca automática do nome da marca (scripts/ops/brand-codemod.ts): troca só texto, nunca comentário, número nem nome de código. */
import { describe, expect, it } from "vitest";
import { BRAND_IMPORT, BRAND_IMPORT_ALIAS, convertBrandText } from "../../scripts/ops/brand-codemod";

const W = "Infin" + "ity";   // a palavra montada: o teste não conta a si mesmo na catraca
const run = (src: string, file = "a.tsx") => convertBrandText(`import x from "x";\n${src}`, file);

describe("convertBrandText", () => {
  it("texto entre aspas vira texto de modelo com a forma certa", () => {
    const r = run(`const a = "Resposta da ${W}"; const b = "Site ${W}"; const c = "Fale com a ${W}";`);
    expect(r.code).toContain("`Resposta ${brand.of}`");
    expect(r.code).toContain("`Site ${brand.name}`");
    expect(r.code).toContain("`Fale ${brand.with}`");
    expect(r.code).toContain(BRAND_IMPORT);
    expect(r.edits).toBe(3);
  });
  it("texto solto do JSX e atributo de texto", () => {
    const r = run(`const a = <p title="Atendimento da ${W}">Equipe ${W} responde</p>;`);
    expect(r.code).toContain("title={`Atendimento ${brand.of}`}");
    expect(r.code).toContain("Equipe {brand.name} responde");
  });
  it("não mexe em comentário, número nem nome de código", () => {
    const src = `// da ${W}\nconst n = Math.min(${W}, 1); const respostaDa${W} = 1;\n/* na ${W} */`;
    const r = run(src);
    expect(r.edits).toBe(0);
    expect(r.code).not.toContain("brand");
  });
  it("o que não dá para trocar sozinho sai como MANUAL e não é alterado", () => {
    const r = run(`type T = "Equipe ${W}"; const a = "x"; const b = "da ${W}";`);
    expect(r.manual.some((m) => m.includes("literal especial"))).toBe(true);
    expect(r.code).toContain(`type T = "Equipe ${W}"`);
    expect(r.code).toContain("`${brand.of}`");
  });
  it("não repete o import e mantém o fim de linha do arquivo", () => {
    const once = run(`const a = "da ${W}";`);
    expect(once.code.split(BRAND_IMPORT).length - 1).toBe(1);
    const crlf = convertBrandText(`import x from "x";\r\nconst a = "da ${W}";\r\n`, "a.ts");
    expect(crlf.code).toContain("\r\n");
    expect(crlf.code.replace(/\r\n/g, "").includes("\n")).toBe(false);
  });
  it("arquivo que já tem uma variável ou parâmetro `brand`: o ajudante entra com outro nome (senão leria o objeto errado)", () => {
    for (const decl of [`function f(brand?: string) { return "Sobre a ${W}"; }`, `const brand = 1; const t = "Sobre a ${W}";`, `const { brand } = x; const t = "Sobre a ${W}";`]) {
      const r = run(decl, "a.ts");
      expect(r.code, decl).toContain("${brandText.the}");
      expect(r.code, decl).toContain(BRAND_IMPORT_ALIAS);
      expect(r.code, decl).not.toContain("${brand.");
    }
    expect(run(`const o = { brand: 1 }; const t = "Sobre a ${W}";`, "a.ts").code).toContain("${brand.the}");   // chave de objeto não ocupa o nome
  });
  it("JSX com quebra de linha colada na 1ª menção sai como MANUAL (r303 B1: a busca não pode pular a 1ª menção)", () => {
    const r = run(`export const A = () => <p>\n  Fale com\n  a ${W}\n</p>;`);
    expect(r.edits).toBe(0);
    expect(r.manual.join("\n")).toContain("JSX com quebra de linha");
    expect(r.code).not.toContain("brand.");
    expect(run(`export const B = () => <p>Fale com a ${W} hoje</p>;`).code).toContain("{brand.with}");   // sem quebra colada converte, com a 1ª menção
  });
  it("onde o nome não é texto de tela vai para MANUAL: comparação, Number(), enum, texto marcado (r303 O1)", () => {
    for (const src of [`const a = (x: string) => x === "${W}";`, `const n = Number("${W}");`, `enum E { A = "${W}" }`, "const q = sql`select '" + W + "'`;"]) {
      const r = run(src, "a.ts");
      expect(r.edits, src).toBe(0);
      expect(r.manual.join("\n"), src).toContain("não é texto de tela");
    }
    expect(run(`const ok = "Resposta da ${W}";`, "a.ts").edits).toBe(1);
  });
});
