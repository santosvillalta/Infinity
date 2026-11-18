import { describe, expect, it } from "vitest";
import { labelPackConflict, unitCountsInLabel } from "../offer-label";

describe("rótulo da opção × tamanho do pacote (r236 M-2)", () => {
  it("lê números de unidades, com milhar em ponto", () => {
    expect(unitCountsInLabel("1.000 unidades")).toEqual([1000]);
    expect(unitCountsInLabel("Kit com 10 un")).toEqual([10]);
    expect(unitCountsInLabel("100 peças")).toEqual([100]);
    expect(unitCountsInLabel("Pacote econômico")).toEqual([]);
    expect(unitCountsInLabel("Pixel P5 pixel módulo 3.9")).toEqual([]);   // modelo/medida não é quantidade
  });
  it("recusa nome que cita outra quantidade que o pacote", () => {
    expect(labelPackConflict("1000 unidades", 100)).toMatch(/diz 1\.000 unidades, mas esta opção vende 100/);
    expect(labelPackConflict("10 unidades", 100)).not.toBeNull();
    expect(labelPackConflict("Caixa de 50 un", 100)).not.toBeNull();
  });
  it("aceita nome que bate com o pacote ou que não cita quantidade", () => {
    expect(labelPackConflict("100 unidades", 100)).toBeNull();
    expect(labelPackConflict("1.000 Unidades", 1000)).toBeNull();
    expect(labelPackConflict("Pacote econômico", 100)).toBeNull();
    expect(labelPackConflict("Unidade avulsa", 1)).toBeNull();
    expect(labelPackConflict("1 unidade", 1)).toBeNull();
  });
});
