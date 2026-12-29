/**
 * R-235 (docs/03-funcionalidades/PESO_UM_LUGAR.md): o peso da peça é digitado em GRAMAS (inteiro) e uma mudança de 10 vezes ou mais pede confirmação.
 * Valor gravado continua em gramas inteiras (`products.weight_grams`).
 */
import { describe, expect, it } from "vitest";
import { formatGrams, unitWeightGramsFromGrams, weightChangeNeedsConfirm, WEIGHT_CONFIRM_FACTOR } from "../weight-input";

describe("unitWeightGramsFromGrams (aba Frete e medidas)", () => {
  it("inteiro em gramas vira o mesmo número; vazio vira null (peso em branco)", () => {
    expect(unitWeightGramsFromGrams("250")).toEqual({ grams: 250 });
    expect(unitWeightGramsFromGrams(" 2 ")).toEqual({ grams: 2 });
    expect(unitWeightGramsFromGrams("")).toEqual({ grams: null });
    expect(unitWeightGramsFromGrams(null)).toEqual({ grams: null });
  });
  it("o que o dono digitava em kg (0,250) é recusado com texto que diz 'gramas' — nunca vira 0 ou 250 sem aviso", () => {
    for (const t of ["0,250", "0.25", "1,5", "1.200", "1,200"]) {
      const r = unitWeightGramsFromGrams(t);
      expect(r, t).toHaveProperty("error");
      expect((r as { error: string }).error).toMatch(/gramas/);
    }
  });
  it("zero, negativo, letra e unidade escrita são recusados", () => {
    for (const t of ["0", "-5", "abc", "250g", "2 kg"]) expect(unitWeightGramsFromGrams(t), t).toHaveProperty("error");
  });
  it("o texto de recusa não fala em 'logs' nem em termo técnico", () => {
    const e = (unitWeightGramsFromGrams("0,2") as { error: string }).error;
    expect(e).not.toMatch(/weightGrams|Number|log/i);
  });
});

describe("weightChangeNeedsConfirm (aviso 'de X para Y')", () => {
  it("o limite é 10 vezes (para mais ou para menos)", () => {
    expect(WEIGHT_CONFIRM_FACTOR).toBe(10);
    expect(weightChangeNeedsConfirm(2, 19)).toBe(false);
    expect(weightChangeNeedsConfirm(2, 20)).toBe(true);
    expect(weightChangeNeedsConfirm(2, 2000)).toBe(true);
    expect(weightChangeNeedsConfirm(2000, 2)).toBe(true);
    expect(weightChangeNeedsConfirm(2000, 201)).toBe(false);
    expect(weightChangeNeedsConfirm(2000, 200)).toBe(true);
  });
  it("primeiro cadastro (sem peso gravado) e valor igual não pedem confirmação", () => {
    expect(weightChangeNeedsConfirm(null, 2000)).toBe(false);
    expect(weightChangeNeedsConfirm(0, 2000)).toBe(false);
    expect(weightChangeNeedsConfirm(250, 250)).toBe(false);
    expect(weightChangeNeedsConfirm(250, null)).toBe(false);
  });
});

describe("formatGrams", () => {
  it("g abaixo de 1 kg, kg a partir dele (igual ao texto que o painel já usava)", () => {
    expect(formatGrams(2)).toBe("2 g");
    expect(formatGrams(200)).toBe("200 g");
    expect(formatGrams(1000)).toBe("1 kg");
    expect(formatGrams(1900)).toBe("1,9 kg");
    expect(formatGrams(2000)).toBe("2 kg");
    expect(formatGrams(1234)).toBe("1,234 kg");
  });
});
