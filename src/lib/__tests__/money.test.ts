import { describe, expect, it } from "vitest";
import { fromDecimal, toDecimal, sum, multiply, percentOf, marginRatio, formatBRL, InvalidMoneyError } from "../money";

describe("money — centavos inteiros", () => {
  it("converte decimais e strings pt-BR/en sem erro de float", () => {
    expect(fromDecimal(1613.73)).toBe(161373);
    expect(fromDecimal("1.613,73")).toBe(161373);
    expect(fromDecimal("332.50")).toBe(33250);
    expect(fromDecimal(0.1 + 0.2)).toBe(30);
    expect(fromDecimal(-0.99)).toBe(-99); // frete negativo do ML é aceito
  });
  it("soma da semana 07/09/2026 bate com a planilha", () => {
    const precos = [49.48, 51.02, 215.93, 332.5, 332.5, 51.02, 292.37, 288.91].map(fromDecimal);
    expect(sum(precos)).toBe(161373);
    expect(toDecimal(sum(precos))).toBe(1613.73);
  });
  it("rejeita não-inteiros", () => {
    expect(() => sum([10.5])).toThrow();
    expect(() => multiply(100, 1.5)).toThrow();
  });
  it("percentual e margem; margem NULL quando lucro é NULL (custo ausente)", () => {
    expect(percentOf(161373, 0)).toBe(0);
    expect(percentOf(10000, 6)).toBe(600);
    expect(marginRatio(43737, 161373)).toBeCloseTo(0.271, 3);
    expect(marginRatio(null, 161373)).toBeNull();
    expect(marginRatio(100, 0)).toBeNull();
  });
  it("formata em BRL", () => {
    expect(formatBRL(161373).replace(/\u00a0/g, " ")).toBe("R$ 1.613,73");
  });
});

describe("money — parse de strings", () => {
  it("aceita prefixo R$ e formato pt-BR com vírgula", () => {
    expect(fromDecimal("R$ 1.679,00")).toBe(167900);
    expect(fromDecimal("49,75")).toBe(4975);
  });

  // R-144: "1.234" (mil duzentos e trinta e quatro, para quem digita em pt-BR) virava R$ 1,23 sem aviso
  it("R-144: recusa o valor ambíguo ou com mais de 2 casas, com erro de validação (nunca grava outro valor)", () => {
    for (const v of ["1.234", "1,234", "12.345", "0.125", "1.2345", "1.234,567", "12.34,56", "1.23.456,00", "1.234.567"])
      expect(() => fromDecimal(v), v).toThrow(InvalidMoneyError);
    expect(() => fromDecimal("abc")).toThrow(InvalidMoneyError);
    expect(() => fromDecimal("")).toThrow(InvalidMoneyError);
    expect(() => fromDecimal("1.234")).toThrow(/vírgula/);
  });
  it("R-144: continua aceitando os formatos sem dúvida", () => {
    expect(fromDecimal("1234")).toBe(123400);
    expect(fromDecimal("1234,5")).toBe(123450);
    expect(fromDecimal("1.234,00")).toBe(123400);
    expect(fromDecimal("1.234.567,89")).toBe(123456789);
    expect(fromDecimal("12.5")).toBe(1250);
    expect(fromDecimal("-0,99")).toBe(-99);
    expect(fromDecimal(" R$ 89,90 ")).toBe(8990);
    expect(fromDecimal(1.234)).toBe(123);   // número já é número: quem converte texto é o chamador
  });
});
