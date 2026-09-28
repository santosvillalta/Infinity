/**
 * Regras de APRESENTAÇÃO do preenchimento automático de endereço (puro, testável).
 * O servidor continua validando o endereço e recalculando o frete; isto só decide o que escrever nos campos.
 */
import { addressLookup, BR_STATES } from "@config/address";

export type AutoFields = { street: string; district: string; city: string; state: string };
type Addr = AutoFields & Record<string, string>;
const KEYS: (keyof AutoFields)[] = ["street", "district", "city", "state"];

/**
 * Aplica o que o provedor encontrou SEM atropelar o cliente: um campo só é (re)escrito se está vazio ou se ainda tem
 * exatamente o valor que o próprio preenchimento automático colocou antes. Número/complemento/destinatário nunca mudam.
 * Valor vazio do provedor (CEP geral sem rua/bairro) não apaga o que existe... exceto o que foi preenchido automaticamente
 * a partir de OUTRO CEP (que ficaria errado).
 */
export function mergeAutofill<T extends Addr>(current: T, lastAuto: Partial<AutoFields> | null, found: AutoFields): { next: T; auto: AutoFields; filled: (keyof AutoFields)[] } {
  const next = { ...current }; const filled: (keyof AutoFields)[] = [];
  for (const k of KEYS) {
    const mine = current[k].trim() !== "" && current[k] !== (lastAuto?.[k] ?? null);
    if (mine) continue;                                        // o cliente digitou/corrigiu: fica como está
    if (found[k]) { (next as Addr)[k] = found[k]; filled.push(k); }
    else if (lastAuto?.[k] && current[k] === lastAuto[k]) (next as Addr)[k] = "";   // resto automático de outro CEP
  }
  return { next, auto: { ...found }, filled };
}

/** Quando a busca por rua pode ir ao servidor: rua ≥ mínimo E contexto (cidade ≥ mínimo + UF válida) — exigência do provedor. */
export function streetSearchReadiness(street: string, city: string, state: string): "ok" | "short" | "context" {
  const s = addressLookup.search;
  if (street.trim().length < s.minStreetChars) return "short";
  if (city.trim().length < s.minCityChars || !(BR_STATES as readonly string[]).includes(state.trim().toUpperCase())) return "context";
  return "ok";
}

/** Sequenciador: só a resposta da ÚLTIMA requisição é aplicada ("Rua A" chegando depois de "Rua ABC" é descartada). */
export function createLatest() {
  let n = 0;
  return { next: () => ++n, isLatest: (id: number) => id === n, cancel: () => { n++; } };
}

/** "Avenida Andrômeda — Jardim Satélite · São José dos Campos/SP · CEP 12230-000" (texto acessível da sugestão). */
export function candidateLabel(c: { street: string; district: string; city: string; state: string; zip: string }): string {
  return [c.street, c.district, `${c.city}/${c.state}`, `CEP ${c.zip.slice(0, 5)}-${c.zip.slice(5)}`].filter(Boolean).join(", ");
}
