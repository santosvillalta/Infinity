/**
 * Rótulo da opção de venda × tamanho do pacote (revisão r236 M-2, 18/11/2026). O rótulo é o que o cliente lê como QUANTIDADE ("100 unidades");
 * renomear não pode contradizer `packQty` (o preço é o do pacote de `packQty` unidades). Heurística conservadora: só olha número seguido de
 * unidade ("100 unidades", "1.000 un", "10 peças"); rótulo sem número ("Pacote econômico") não é barrado.
 */
const COUNT = /(\d[\d.]*)\s*(?:un\b|unid\w*|unidades?|p[çc]s?\b|pcs\b|pe[çc]as?|placas?)/gi;   // só unidades "de contagem": "P5 pixel" ou "módulo 3.9" não são quantidade

/** Números de unidades citados no rótulo (milhar com ponto: "1.000" = 1000). */
export function unitCountsInLabel(label: string): number[] {
  return [...label.matchAll(COUNT)].map((m) => Number(m[1]!.replace(/\./g, ""))).filter((n) => Number.isFinite(n));
}

/** Mensagem de recusa se o rótulo cita uma quantidade diferente do pacote; `null` se está tudo certo. */
export function labelPackConflict(label: string, packQty: number): string | null {
  const bad = unitCountsInLabel(label).find((n) => n !== packQty);
  if (bad === undefined) return null;
  return `O nome diz ${bad.toLocaleString("pt-BR")} unidades, mas esta opção vende ${packQty.toLocaleString("pt-BR")} por pacote (o preço é o do pacote). Ajuste o nome para ${packQty.toLocaleString("pt-BR")} ou crie uma opção nova com o outro tamanho.`;
}
