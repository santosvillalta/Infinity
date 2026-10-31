/**
 * Parte SÓ DE NODE dos ganchos do Next (`src/instrumentation.ts` importa este arquivo dentro de `if (process.env.NEXT_RUNTIME === "nodejs")`,
 * o padrão do Next: assim o empacotador tira este código do pacote edge — o middleware. Antes, o sinal do R-23 entrava no pacote edge
 * pela cadeia ops-signals → audit → db → config/env → dotenv e o `next dev` respondia 500 em toda página).
 */
import { clientIpPolicyBootError, productionSecretsError } from "./lib/runtime-env";
import { recordOpsSignal } from "./modules/ops/ops-signals";

/**
 * Travas de subida (R-52, R-85): em produção, sem a política de IP válida ou com segredo ausente/curto/público, escreve as mensagens
 * e encerra com código 1 (um erro lançado deixaria o servidor de pé respondendo 500 — ver o comentário de `instrumentation.ts`).
 */
export function registerNode() {
  const refusals = [clientIpPolicyBootError(process.env), productionSecretsError(process.env)].filter((r): r is string => !!r);
  if (refusals.length) {
    for (const r of refusals) console.error(r);
    process.exit(1);
  }
}

/**
 * R-23 completo (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §9): erro numa página, ação ou rota → sinal de operação com a
 * ROTA-PADRÃO (`/produto/[slug]`), nunca o endereço real nem a mensagem. Revisão do #163, M-1: `void` — a resposta não espera a
 * gravação (banco fora = timeout do Prisma); o sinal nunca lança.
 */
export function reportRequestError(context: { routePath?: unknown }) {
  void recordOpsSignal("http_5xx", { key: typeof context?.routePath === "string" ? context.routePath : "?" });
}
