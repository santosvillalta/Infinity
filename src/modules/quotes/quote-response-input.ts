/**
 * R-102 — o total que a PÁGINA do cliente mostrou quando ele clicou em "Aprovar" (campo escondido do formulário). Só inteiro
 * não negativo em centavos; qualquer outra coisa (campo ausente, página antiga em cache, valor adulterado) → null, e a action
 * recusa a aprovação sem chamar o serviço (lado seguro).
 */
export function seenTotalFrom(v: FormDataEntryValue | null): number | null {
  if (typeof v !== "string" || !/^\d{1,12}$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}
