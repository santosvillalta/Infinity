/**
 * Gancho de inicialização do servidor (convenção do Next: `register()` roda uma vez por servidor). No Next 15.5 em produção,
 * roda já na subida: o construtor do servidor chama `prepare()` (fora do modo dev, independente da pré-carga e também no modo
 * mínimo). Em produção, escreve a(s) mensagem(ns) e encerra com código 1 quando falta a política de IP válida (R-52) ou um
 * segredo é ausente, curto ou público (R-85) — esse `prepare()` não é aguardado e o Next só registra o erro ("Failed to
 * prepare server"): um erro lançado deixaria o servidor de pé respondendo 500. Worker, scripts e testes não passam por aqui.
 * Ver docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md e docs/07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md.
 */
/**
 * R-23 completo (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §9): erro numa página, ação ou rota (o Next responde 5xx) → sinal de
 * operação com a ROTA-PADRÃO (`/produto/[slug]`), nunca o endereço real (pode ter token ou cupom) nem a mensagem. Nunca lança.
 */
export async function onRequestError(_error: unknown, _request: { path: string; method: string; headers: unknown }, context: { routePath: string; routeType: string; [k: string]: unknown }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { recordOpsSignal } = await import("./modules/ops/ops-signals");
    // revisão do #163, M-1: `void` — não espera a gravação (banco fora = timeout do Prisma); o sinal nunca lança
    void recordOpsSignal("http_5xx", { key: typeof context?.routePath === "string" ? context.routePath : "?" });
  } catch { /* o alerta nunca derruba a resposta */ }
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { clientIpPolicyBootError, productionSecretsError } = await import("./lib/runtime-env");
  const refusals = [clientIpPolicyBootError(process.env), productionSecretsError(process.env)].filter((r): r is string => !!r);
  if (refusals.length) {
    for (const r of refusals) console.error(r);
    process.exit(1);
  }
}
