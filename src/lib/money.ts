/**
 * Dinheiro é SEMPRE inteiro em centavos (regra 15 do PROJECT_CONTEXT).
 * Nada aqui usa float para somar; a única conversão float→int é `fromDecimal`, arredondada meio-para-cima.
 */
export type Cents = number;

const assertInt = (v: number, what: string) => {
  if (!Number.isInteger(v)) throw new TypeError(`${what} deve ser inteiro em centavos, recebido ${v}`);
};

/**
 * "1613.73" | 1613.73 | "1.613,73" | "R$ 1.613,73" → 161373
 * Regra de parse de string: se houver vírgula, o formato é pt-BR (ponto = milhar, vírgula = decimal);
 * sem vírgula, o ponto é decimal ("332.50"). Strings pt-BR SEM vírgula ("1.613") são ambíguas e
 * devem ser evitadas na origem (importadores normalizam via número, não via string).
 */
export function fromDecimal(value: number | string): Cents {
  let n: number;
  if (typeof value === "number") n = value;
  else {
    let s = value.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    n = Number(s);
  }
  if (!Number.isFinite(n)) throw new TypeError(`Valor monetário inválido: ${value}`);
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
