/**
 * Dinheiro é SEMPRE inteiro em centavos (regra 15 do PROJECT_CONTEXT).
 * Nada aqui usa float para somar; a única conversão float→int é `fromDecimal`, arredondada meio-para-cima.
 */
import { ValidationError } from "./errors";

export type Cents = number;

const assertInt = (v: number, what: string) => {
  if (!Number.isInteger(v)) throw new TypeError(`${what} deve ser inteiro em centavos, recebido ${v}`);
};

/** Texto digitado que não é um valor em reais sem dúvida (R-144). É erro de validação: o painel mostra a mensagem. */
export class InvalidMoneyError extends ValidationError {
  constructor(value: unknown) {
    super(`Valor em reais inválido: “${String(value).slice(0, 40)}”. Use vírgula para os centavos (ex.: 1234,56 ou 1.234,56).`);
    this.name = "InvalidMoneyError";
  }
}

/**
 * "1613.73" | 1613.73 | "1.613,73" | "R$ 1.613,73" → 161373
 * Regra de parse de string: se houver vírgula, o formato é pt-BR (ponto = milhar em grupos de 3, vírgula = decimal);
 * sem vírgula, um ponto é decimal ("332.50"). R-144: no máximo 2 casas depois do separador decimal — "1.234" (mil duzentos e
 * trinta e quatro, para quem digita em pt-BR) e "1,234" são AMBÍGUOS e são recusados, nunca gravados como R$ 1,23.
 */
export function fromDecimal(value: number | string): Cents {
  let n: number;
  if (typeof value === "number") n = value;
  else {
    const s = value.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
    const ptBr = /^-?\d{1,3}(\.\d{3})*(,\d{1,2})?$|^-?\d+(,\d{1,2})?$/;
    const dotDecimal = /^-?\d+(\.\d{1,2})?$/;
    if (s.includes(",") ? !ptBr.test(s) : !dotDecimal.test(s)) throw new InvalidMoneyError(value);
    n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  }
  if (!Number.isFinite(n)) throw new InvalidMoneyError(value);
  return Math.round(n * 100 + (n >= 0 ? 1e-9 : -1e-9));
}

export function toDecimal(cents: Cents): number {
  assertInt(cents, "cents");
  return cents / 100;
}

export function sum(values: Iterable<Cents>): Cents {
  let t = 0;
  for (const v of values) { assertInt(v, "parcela"); t += v; }
  return t;
}

export function multiply(cents: Cents, qty: number): Cents {
  assertInt(cents, "cents"); assertInt(qty, "qty");
  return cents * qty;
}

/** Percentual com arredondamento meio-para-cima em centavos (ex.: imposto, desconto %). */
export function percentOf(cents: Cents, percent: number): Cents {
  assertInt(cents, "cents");
  return Math.round((cents * percent) / 100);
}

/** Margem = lucro / receita. Retorna null se receita <= 0 ou se lucro for null (custo ausente). */
export function marginRatio(profit: Cents | null, revenue: Cents): number | null {
  if (profit === null || revenue <= 0) return null;
  return profit / revenue;
}

export function formatBRL(cents: Cents): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(toDecimal(cents));
}
