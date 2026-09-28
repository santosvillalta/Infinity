/**
 * GUARDRAILS DA IA (Etapa 23D.3C) — só o servidor lê.
 * Orçamento conta TENTATIVAS de chamada ao provedor (sucesso ou falha), nunca reaproveitamento do cache.
 */
export const AI_GUARDRAILS = {
  /** chamadas ao provedor por dia (fuso de São Paulo), somando todos os usuários */
  maxCallsPerDay: 200,
  /** chamadas ao provedor por mês (calendário, fuso de São Paulo), somando todos os usuários */
  maxCallsPerMonth: 3000,
  /** tempo máximo de uma chamada ao provedor (ms); o serviço também corta, mesmo se o adapter não respeitar */
  providerTimeoutMs: 25_000,
  /** chamadas ao provedor por usuário por dia */
  maxCallsPerUserPerDay: 40,
  /** tokens máximos de saída por chamada */
  maxOutputTokens: 1500,
  /** circuit breaker: falhas SEGUIDAS do provedor que abrem o circuito e quanto tempo ele fica aberto */
  breakerFailureThreshold: 3,
  breakerCooldownMs: 10 * 60_000,
};
