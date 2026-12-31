/**
 * Avisos do carrinho que atravessam uma recarga ou a saída da tela, guardados no navegador (`sessionStorage`). Valem por pouco tempo e só
 * para peça que está no carrinho: aviso velho não volta (B1 da r308). Sem armazenamento, falha em silêncio: a releitura mostra só o número.
 */
const TTL_MS = 10 * 60_000;                      // o mesmo prazo do aviso de estoque
const ERROR = "infinity:erro-carrinho:";
/** gravação sem resposta que a recarga dos 15 s não pode apagar: guarda o que foi PEDIDO, para comparar com o carrinho recarregado */
const LOST = "infinity:perdido-carrinho:";

const put = (key: string, value: unknown) => { try { sessionStorage.setItem(key, JSON.stringify({ value, at: Date.now() })); } catch { /* sem armazenamento */ } };
/** entrega uma vez; vencido ou em formato que não é este: apaga e não entrega */
function take(key: string): { value: unknown } | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return null;
    sessionStorage.removeItem(key);
    const kept = JSON.parse(raw) as { value?: unknown; at?: unknown };
    return typeof kept?.at === "number" && Date.now() - kept.at < TTL_MS && kept.value !== undefined ? { value: kept.value } : null;
  } catch { return null; }
}
const keys = (prefix: string) => {
  try { return Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).filter((k) => k.startsWith(prefix)); } catch { return []; }
};

export const keepError = (id: string, message: string) => put(ERROR + id, message);
/** Erro que sobreviveu a sair da tela ou recarregar: mostra uma vez. */
export function takeKeptError(id: string): string | null {
  const kept = take(ERROR + id);
  return typeof kept?.value === "string" ? kept.value : null;
}
export const keepLost = (id: string, want: number | null) => put(LOST + id, want);
export function takeKeptLost(): [string, number | null][] {
  return keys(LOST).flatMap((k) => {
    const kept = take(k);
    return kept ? [[k.slice(LOST.length), kept.value as number | null] as [string, number | null]] : [];
  });
}
/** O que é de peça que não está no carrinho não tem onde aparecer, e não pode voltar se ela for comprada de novo. */
export function forgetNotInCart(inCart: readonly string[]) {
  for (const prefix of [ERROR, LOST]) {
    for (const k of keys(prefix)) if (!inCart.includes(k.slice(prefix.length))) { try { sessionStorage.removeItem(k); } catch { /* idem */ } }
  }
}
