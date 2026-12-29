/**
 * R-235 (PESO_UM_LUGAR.md) — estrutura das telas: o peso (da peça e do pacote) é editado SÓ na aba "Frete e medidas"; a aba "Venda" só mostra e leva para lá.
 * Lê o código-fonte (como os demais testes de tela deste diretório).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(path.resolve(__dirname, "../../../..", p), "utf8");
const page = read("src/app/(admin)/admin/produtos/[id]/page.tsx");
const actions = read("src/app/(admin)/admin/produtos/actions.ts");
const section = read("src/components/admin/product-freight-section.tsx");
const guard = read("src/components/admin/weight-change-guard.tsx");
const venda = page.slice(page.indexOf("async function VendaTab"));
const medidas = page.slice(page.indexOf('tab === "medidas"'), page.indexOf('tab === "medidas"') + 900);

describe("aba Frete e medidas: um lugar só", () => {
  it("a aba usa a seção única (resumo + peça + pacote de cada opção)", () => {
    expect(medidas).toContain("ProductFreightSection");
    for (const t of ["O que o frete vai usar agora", "Uma peça", "Pacote pronto de cada opção", "Peso de 1 peça (g)", "Peso da caixa (g)"]) expect(section, t).toContain(t);
  });
  it("o peso da peça é digitado em gramas (weightG), não em kg", () => {
    expect(section).toContain('name="weightG"');
    expect(page + section).not.toContain('name="weightKg"');
    expect(actions).toContain('fd.get("weightG")');
    expect(actions).not.toContain('fd.get("weightKg")');
  });
  it("o pacote de cada opção continua gravando por setOfferPackageAction, agora de volta para a aba medidas", () => {
    expect(section).toContain("packageWeightGrams");
    expect(actions).toMatch(/setOfferPackageAction[\s\S]*back\(id, "medidas"/);
  });
  it("as duas gravações têm o aviso de mudança grande (peça e pacote)", () => {
    expect((section.match(/<WeightChangeGuard/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(guard).toContain("Sim, salvar");
    expect(guard).toContain("Voltar e corrigir");
  });
  it("a confirmação fica presa ao VALOR mostrado no aviso (r273, MÉDIA 1): guarda o número, compara no envio, fecha o aviso ao mexer no campo e não sobra se o navegador barrar", () => {
    expect(guard).toMatch(/useRef<number \| null>/);                          // guarda o peso confirmado, não um sim/não
    expect(guard).not.toMatch(/confirmed\.current = true/);
    expect(guard).toMatch(/confirmed\.current === r\.grams/);                // só passa se o campo ainda é o valor confirmado
    expect(guard).toMatch(/addEventListener\("input"/);                      // mexeu no campo → o aviso fecha
    expect(guard).toMatch(/requestSubmit\(\);\s*\n\s*confirmed\.current = null/);  // envio barrado pelo navegador → nada guardado
  });
});

describe("aba Venda: só leitura e atalho", () => {
  it("sem formulário de pacote nem campo de peso", () => {
    expect(venda).not.toContain("setOfferPackageAction");
    expect(venda).not.toContain("packageWeightGrams");
    expect(venda).not.toContain("Peso e medidas do pacote");
  });
  it("cada opção mostra o peso do frete e leva para a aba Frete e medidas", () => {
    expect(venda).toContain("Frete usa:");
    expect(venda).toMatch(/aba=medidas#opcao-/);
  });
});
