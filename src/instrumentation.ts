/**
 * Gancho de inicialização do servidor (convenção do Next: `register()` roda uma vez por servidor; no Next 15.5 em produção,
 * já na subida, pela pré-carga das rotas). R-52: em produção sem política de IP, escreve a mensagem e encerra com código 1 —
 * um erro lançado deixaria o servidor de pé respondendo 500 (a pré-carga não é aguardada e o Next trata erros do processo).
 * Worker, scripts e testes não passam por aqui. Ver docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { clientIpPolicyBootError } = await import("./lib/runtime-env");
  const refusal = clientIpPolicyBootError(process.env);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
}
