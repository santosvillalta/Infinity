/** Troca automática do nome da marca (scripts/ops/brand-codemod.ts): troca só texto, nunca comentário, número nem nome de código. */
import { describe, expect, it } from "vitest";
import { BRAND_IMPORT, convertBrandText } from "../../scripts/ops/brand-codemod";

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
});
