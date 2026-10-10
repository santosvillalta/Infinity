/**
 * Guardas de ambiente SEM dependências — podem rodar no gancho de inicialização do servidor (`src/instrumentation.ts`).
 * "Produção" = NODE_ENV=production E APP_ENV diferente de "test"/"e2e"/"development"/"staging-demo". O build/`next start` de
 * E2E roda com NODE_ENV=production, por isso APP_ENV desambigua; a demonstração local (`docker-compose.demo.yml`) usa
 * staging-demo.
 */
type RawEnv = Record<string, string | undefined>;

export function isProductionRuntime(env: RawEnv = process.env) {
  return env.NODE_ENV === "production" && !["test", "e2e", "development", "staging-demo"].includes(env.APP_ENV ?? "");
}

const IP_POLICIES = ["x-forwarded-for", "x-real-ip"];
/** Valor recebido para a mensagem: uma linha só, no máximo 40 caracteres, entre aspas (não é segredo, mas é texto livre). */
const shown = (v: string) => JSON.stringify(v.replace(/\s+/g, " ").slice(0, 40));

/**
 * R-52 (decisão do dono, 10/10/2026): em produção o servidor não sobe sem a política de IP — sem ela nenhum limite por IP da
 * loja e do login do painel funciona (`src/lib/client-ip.ts`). Devolve a mensagem de recusa, que diz a variável exata e os
 * valores aceitos, ou null. Ver docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md.
 */
export function clientIpPolicyBootError(env: RawEnv = process.env): string | null {
  if (!isProductionRuntime(env)) return null;
  const raw = env.CLIENT_IP_SOURCE;
  if (raw && IP_POLICIES.includes(raw)) {
    // mesmo critério de `config/env.ts` (vazio = padrão 1; senão inteiro de 1 a 5): inválido não sobe — subiria respondendo 500
    const hops = env.TRUSTED_PROXY_HOPS;
    if (hops === undefined || hops === "" || [1, 2, 3, 4, 5].includes(Number(hops))) return null;
    return `[R-52] Produção com TRUSTED_PROXY_HOPS inválido: o servidor NÃO vai subir. Use um inteiro de 1 a 5 (padrão 1, se vazio) com o número de proxies confiáveis à frente do app (valor atual: ${shown(hops)}). Detalhes: docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md`;
  }
  const current = !raw ? "ausente" : raw === "none" ? "none" : shown(raw);
  return [
    `[R-52] Produção sem política de IP: o servidor NÃO vai subir. Defina a variável CLIENT_IP_SOURCE no ambiente do deploy (valor atual: ${current}):`,
    "  - CLIENT_IP_SOURCE=x-forwarded-for — o proxy confiável ACRESCENTA o IP do visitante ao X-Forwarded-For; defina também TRUSTED_PROXY_HOPS (1 a 5, padrão 1) com o número de proxies confiáveis à frente do app;",
    "  - CLIENT_IP_SOURCE=x-real-ip — o proxy confiável SOBRESCREVE o X-Real-IP com o IP do visitante.",
    "Sem isso, nenhum limite por IP da loja e do login do painel funciona. Detalhes: docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md",
  ].join("\n");
}
