/**
 * Gancho de inicialização do servidor (convenção do Next: `register()` roda uma vez por servidor). No Next 15.5 em produção,
 * roda já na subida: o construtor do servidor chama `prepare()` (fora do modo dev, independente da pré-carga e também no modo
 * mínimo). R-52: em produção sem política de IP válida, escreve a mensagem e encerra com código 1 — esse `prepare()` não é
 * aguardado e o Next só registra o erro ("Failed to prepare server"): um erro lançado deixaria o servidor de pé respondendo
 * 500. Worker, scripts e testes não passam por aqui. Ver docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md.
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
