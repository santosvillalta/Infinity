import { describe, expect, it } from "vitest";
import { candidateLabel, createLatest, mergeAutofill, streetSearchReadiness } from "../address-model";

const base = { zip: "", street: "", number: "", complement: "", district: "", city: "", state: "", recipient: "" };
const found = { street: "Rua Teste Alfa", district: "Bairro Teste", city: "São Paulo", state: "SP" };

describe("preenchimento automático não atropela o cliente", () => {
  it("campos vazios são preenchidos; número e complemento nunca", () => {
    const { next, filled } = mergeAutofill({ ...base, number: "10", complement: "sala 2" }, null, found);
    expect(next).toMatchObject({ ...found, number: "10", complement: "sala 2" });
    expect(filled.sort()).toEqual(["city", "district", "state", "street"]);
  });
  it("campo editado pelo cliente é mantido; o que veio do CEP anterior é trocado", () => {
    const first = mergeAutofill(base, null, found);
    const edited = { ...first.next, district: "Bairro corrigido pelo cliente" };
    const second = mergeAutofill(edited, first.auto, { street: "Avenida Teste Beta", district: "Outro", city: "São Paulo", state: "SP" });
    expect(second.next).toMatchObject({ street: "Avenida Teste Beta", district: "Bairro corrigido pelo cliente" });
  });
  it("CEP geral (sem rua/bairro) limpa só o que era automático de outro CEP", () => {
    const first = mergeAutofill(base, null, found);
    const mine = { ...first.next, street: "Rua digitada" };
    const r = mergeAutofill(mine, first.auto, { street: "", district: "", city: "Campinas", state: "SP" });
    expect(r.next).toMatchObject({ street: "Rua digitada", district: "", city: "Campinas" });
  });
});

describe("busca por rua", () => {
  it("exige rua ≥ 3 e contexto (cidade + UF válida)", () => {
    expect(streetSearchReadiness("Av", "São Paulo", "SP")).toBe("short");
    expect(streetSearchReadiness("Avenida", "", "SP")).toBe("context");
    expect(streetSearchReadiness("Avenida", "São Paulo", "XX")).toBe("context");
    expect(streetSearchReadiness("Avenida", "São Paulo", "sp")).toBe("ok");
  });
  it("resposta antiga ('Rua A') não sobrescreve a nova ('Rua ABC')", async () => {
    const seq = createLatest(); const applied: string[] = [];
    const call = (q: string, ms: number) => { const id = seq.next(); return new Promise<void>((r) => setTimeout(() => { if (seq.isLatest(id)) applied.push(q); r(); }, ms)); };
    await Promise.all([call("Rua A", 30), call("Rua ABC", 5)]);
    expect(applied).toEqual(["Rua ABC"]);
    const id = seq.next(); seq.cancel(); expect(seq.isLatest(id)).toBe(false);          // escolher/limpar cancela a pendente
  });
  it("rótulo acessível diferencia resultados", () => {
    expect(candidateLabel({ street: "Avenida Andrômeda", district: "Jardim Satélite", city: "São José dos Campos", state: "SP", zip: "12230000" }))
      .toBe("Avenida Andrômeda, Jardim Satélite, São José dos Campos/SP, CEP 12230-000");
  });
});
