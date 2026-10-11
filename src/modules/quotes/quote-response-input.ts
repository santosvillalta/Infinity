/**
 * R-102 — a impressão digital dos valores que a PÁGINA do cliente mostrou quando ele clicou em "Aprovar" (campo escondido do
 * formulário; ver `quote-values.ts`). Só 64 caracteres hexadecimais; qualquer outra coisa (campo ausente, página antiga em
 * cache, valor adulterado) → null, e a action recusa a aprovação sem chamar o serviço (lado seguro). O serviço também exige.
 */
export function seenValuesFrom(v: FormDataEntryValue | null): string | null {
  return typeof v === "string" && /^[a-f0-9]{64}$/.test(v) ? v : null;
}
