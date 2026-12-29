/**
 * Peso por UNIDADE digitado em GRAMAS (inteiro) na aba "Frete e medidas" (R-235 — docs/03-funcionalidades/PESO_UM_LUGAR.md; antes, R-216, era em kg).
 * O valor gravado continua em gramas inteiras (`products.weight_grams`). O pacote de cada opção (peso da caixa, também em gramas) fica na MESMA aba.
 * Decimal ("0,250", "1.200") é recusado com texto claro: quem ainda pensa em kg nunca grava um número errado sem ver.
 * Peça de menos de 1 g: deixar em branco e preencher o pacote da opção.
 */
export const UNIT_WEIGHT_NOT_INTEGER =
  "Peso: digite só números inteiros, em gramas (ex.: 250 para 250 g). O peso agora é em gramas, não em quilos. Peça com menos de 1 g: deixe em branco e preencha o pacote da opção.";
export const UNIT_WEIGHT_ZERO = "Peso: informe um valor maior que zero, ou deixe o campo em branco.";
export const STALE_WEIGHT_FORM =
  "Esta tela foi aberta antes de uma atualização e o peso agora é digitado em gramas. Recarregue a página e digite o peso de novo; nada foi salvo.";

export function unitWeightGramsFromGrams(text: unknown): { grams: number | null } | { error: string } {
  const t = String(text ?? "").trim();
  if (!t) return { grams: null };
  if (!/^\d+$/.test(t)) return { error: UNIT_WEIGHT_NOT_INTEGER };
  const grams = Number(t);
  if (!Number.isSafeInteger(grams)) return { error: UNIT_WEIGHT_NOT_INTEGER };
  return grams < 1 ? { error: UNIT_WEIGHT_ZERO } : { grams };
}

/** Mudança de peso de 10 vezes ou mais (para mais ou para menos) pede confirmação antes de salvar (aviso "de X para Y"). */
export const WEIGHT_CONFIRM_FACTOR = 10;

const positive = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

export function weightChangeNeedsConfirm(currentGrams: number | null | undefined, nextGrams: number | null | undefined): boolean {
  if (!positive(currentGrams) || !positive(nextGrams)) return false;   // primeiro cadastro ou campo esvaziado: sem comparação
  const hi = Math.max(currentGrams, nextGrams); const lo = Math.min(currentGrams, nextGrams);
  return hi / lo >= WEIGHT_CONFIRM_FACTOR;
}

/** "2 g", "200 g", "1 kg", "1,9 kg" — o mesmo texto de peso que o painel já usava. */
export const formatGrams = (g: number) =>
  g >= 1000 ? `${(g / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg` : `${g.toLocaleString("pt-BR")} g`;
