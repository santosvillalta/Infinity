/**
 * Sinais de OPERAÇÃO para o alerta por e-mail (R-23 completo; docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §9): erro 5xx, tarefa
 * automática com erro, webhook do Mercado Pago recusado ou com falha nossa, Melhor Envio recusando o token. Grava na auditoria UMA linha
 * `ops.<sinal>` por sinal e chave (job, rota) a cada 5 min POR PROCESSO, com a contagem do que veio no meio (`after.count`) — um robô
 * ou um erro em laço nunca enche a auditoria. Nunca lança (o chamador está no meio de uma resposta ou de um job). Só dado seguro: a
 * chave (nome do job, rota-PADRÃO, nome do provedor) numa linha curta e o código HTTP — nunca endereço real, corpo, mensagem de erro.
 */
export const OPS_SIGNALS = ["http_5xx", "job_failed", "webhook_rejected", "webhook_error", "shipping_auth_failed", "backup_config_invalid", "worker_stalled",
  // Mercado Livre E1-a (R-158; MERCADO_LIVRE_INTEGRACAO.md §5.1): a renovação foi recusada de vez — o dono precisa clicar "Conectar" de novo
  "ml_reconnect_required"] as const;
export type OpsSignal = (typeof OPS_SIGNALS)[number];

const THROTTLE_MS = 5 * 60_000;
const MAX_KEYS = 500;   // teto da memória: as chaves são poucas (jobs, rotas-padrão), mas nada cresce sem limite
const state = new Map<string, { lastWrite: number; pending: number }>();

const safeKey = (v: unknown) => String(v ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);

/** Registra o sinal; `true` = gravou uma linha agora. */
export async function recordOpsSignal(signal: OpsSignal, detail: { key?: string; status?: number } = {}, o: { now?: number } = {}): Promise<boolean> {
  try {
    const now = o.now ?? Date.now();
    const key = safeKey(detail.key);
    const id = `${signal}|${key}`;
    let s = state.get(id);
    if (!s) { if (state.size >= MAX_KEYS) state.clear(); s = { lastWrite: Number.NEGATIVE_INFINITY, pending: 0 }; state.set(id, s); }
    s.pending++;
    if (now - s.lastWrite < THROTTLE_MS) return false;
    const count = s.pending; s.pending = 0; s.lastWrite = now;
    const status = typeof detail.status === "number" && Number.isInteger(detail.status) && detail.status >= 100 && detail.status <= 599 ? detail.status : undefined;
    const { audit } = await import("@/modules/audit/audit.service");   // tardio: o gancho do Next importa este arquivo sem abrir o banco na subida
    await audit({ actorType: "system", action: `ops.${signal}`, entityType: "ops", entityId: null, after: { ...(key ? { key } : {}), ...(status !== undefined ? { status } : {}), count } });
    return true;
  } catch { return false; }
}

/** Só para teste. */
export function resetOpsSignalsForTest() { state.clear(); }
