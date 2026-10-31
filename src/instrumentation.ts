/**
 * Gancho de inicialização do servidor (convenção do Next: `register()` roda uma vez por servidor). No Next 15.5 em produção,
 * roda já na subida: o construtor do servidor chama `prepare()` (fora do modo dev, independente da pré-carga e também no modo
 * mínimo). Em produção, escreve a(s) mensagem(ns) e encerra com código 1 quando falta a política de IP válida (R-52) ou um
 * segredo é ausente, curto ou público (R-85) — esse `prepare()` não é aguardado e o Next só registra o erro ("Failed to
 * prepare server"): um erro lançado deixaria o servidor de pé respondendo 500. Worker, scripts e testes não passam por aqui.
 * Ver docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md e docs/07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md.
 *
 * Este arquivo é empacotado também para o runtime EDGE (middleware). Todo código só de Node fica em `instrumentation-node.ts`,
 * importado DENTRO de `if (process.env.NEXT_RUNTIME === "nodejs")` — o padrão do Next: a variável vira literal em cada runtime e o
 * empacotador elimina o bloco no edge. Um `if (… !== "nodejs") return;` antes do import NÃO elimina (no `next dev` toda página dava
 * 500 com "Can't resolve 'path'"); `config/__tests__/instrumentation-edge.test.ts` trava o padrão.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNode } = await import("./instrumentation-node");
    registerNode();
  }
}

/**
 * R-23 completo (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §9): erro numa página, ação ou rota (o Next responde 5xx) → sinal de
 * operação com a ROTA-PADRÃO (`/produto/[slug]`), nunca o endereço real (pode ter token ou cupom) nem a mensagem. Nunca lança.
 */
export async function onRequestError(_error: unknown, _request: { path: string; method: string; headers: unknown }, context: { routePath: string; routeType: string; [k: string]: unknown }) {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      const { reportRequestError } = await import("./instrumentation-node");
      reportRequestError(context);
    } catch { /* o alerta nunca derruba a resposta */ }
  }
}
