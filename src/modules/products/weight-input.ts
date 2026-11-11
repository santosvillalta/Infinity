/**
 * Peso por UNIDADE digitado em kg na aba "Frete e medidas" → gramas inteiras (R-216 — docs/03-funcionalidades/PESO_DO_PACOTE.md).
 * Peso que arredonda para 0 g (peça de menos de meio grama, como um pixel) é RECUSADO com texto claro: antes virava 0 e o painel mostrava
 * "weightGrams: Number must be greater than 0". O caminho certo é o peso do pacote, por opção de venda, na aba Venda.
 */
export const UNIT_WEIGHT_TOO_SMALL =
  "O peso por unidade ficou menor que 1 g e o frete não consegue usar isso. Para peça muito leve vendida em pacote, preencha o peso e as medidas do pacote em cada opção na aba Venda e deixe este campo em branco.";

export function unitWeightGramsFromKg(text: unknown): { grams: number | null } | { error: string } {
  const t = String(text ?? "").replace(",", ".").trim();
  if (!t) return { grams: null };
  const kg = Number(t);
  if (!Number.isFinite(kg)) return { error: "Peso: use só números (ex.: 0,250 para 250 g)." };
  if (kg <= 0) return { error: "Peso: informe um valor maior que zero, ou deixe o campo em branco." };
  const grams = Math.round(kg * 1000);
  return grams < 1 ? { error: UNIT_WEIGHT_TOO_SMALL } : { grams };
}
