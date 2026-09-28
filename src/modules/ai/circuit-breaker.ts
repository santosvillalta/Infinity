/**
 * Circuit breaker do provedor de IA (Etapa 23D.3C). Falhas SEGUIDAS do provedor (timeout, HTTP, sem saída estruturada)
 * abrem o circuito: por um período nenhuma chamada é feita e a tela mostra "pausada". Depois do período, UMA chamada
 * de teste é permitida (meio-aberto): sucesso fecha; falha reabre.
 * Resposta inválida do modelo NÃO conta: o provedor está no ar, a resposta é que foi recusada pela validação.
 * Estado em memória do processo (limitação: com várias instâncias, cada uma tem o seu).
 */
import { AI_GUARDRAILS as G } from "@config/ai";

type State = { failures: number; openUntil: number | null; halfOpenInFlight: boolean };
let st: State = { failures: 0, openUntil: null, halfOpenInFlight: false };

export function breakerStatus(now = Date.now()): "closed" | "open" | "half_open" {
  if (st.openUntil === null) return "closed";
  return now < st.openUntil ? "open" : "half_open";
}
/** Pode chamar o provedor agora? No meio-aberto, só uma chamada de teste por vez. */
export function breakerAllows(now = Date.now()) {
  const s = breakerStatus(now);
  if (s === "closed") return true;
  if (s === "open" || st.halfOpenInFlight) return false;
  st.halfOpenInFlight = true;
  return true;
}
export function breakerSuccess() { st = { failures: 0, openUntil: null, halfOpenInFlight: false }; }
export function breakerFailure(now = Date.now()) {
  const wasHalfOpen = breakerStatus(now) === "half_open";
  st.failures += 1; st.halfOpenInFlight = false;
  if (wasHalfOpen || st.failures >= G.breakerFailureThreshold) st.openUntil = now + G.breakerCooldownMs;
}
export function breakerReleaseTrial() { st.halfOpenInFlight = false; }
export function resetBreakerForTests() { st = { failures: 0, openUntil: null, halfOpenInFlight: false }; }
