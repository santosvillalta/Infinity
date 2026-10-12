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

/** `TRUSTED_PROXY_HOPS`: vazio = padrão 1; senão inteiro de 1 a 5 (mesmo critério de `config/env.ts`). */
const proxyHopsValid = (hops: string | undefined) => hops === undefined || hops === "" || [1, 2, 3, 4, 5].includes(Number(hops));

/** Política de IP do cliente válida (R-33/R-52): origem confiável declarada e número de proxies aceitável. */
export function clientIpPolicyValid(env: RawEnv = process.env) {
  return IP_POLICIES.includes(env.CLIENT_IP_SOURCE ?? "") && proxyHopsValid(env.TRUSTED_PROXY_HOPS);
}

/**
 * R-85: trechos de valores PÚBLICOS de segredo (os de exemplo do repositório e senhas de desenvolvimento). Um valor que os
 * contém não é segredo, mesmo com tamanho suficiente (ex.: o exemplo do `.env.example` com sufixo).
 */
const PUBLIC_SECRET_MARKERS = ["change-me", "changeme", "dev-only", "[configurar", "example", "exemplo"];
/** Menos caracteres diferentes que isso = valor trivial (ex.: 32 vezes "a"); um valor aleatório de 32 bytes tem dezenas. */
const MIN_DISTINCT_CHARS = 10;
const trivial = (v: string) => new Set(v).size < MIN_DISTINCT_CHARS;

/** Problema do `AUTH_SECRET` para produção (null = serve). Nunca devolve o valor. */
export function authSecretProblem(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();   // `config/env.ts` usa o valor aparado; o Auth.js lê o cru, que nunca é mais fraco que o aparado
  if (!v) return "ausente";
  if (v.length < 32) return "tem menos de 32 caracteres";
  if (PUBLIC_SECRET_MARKERS.some((m) => v.toLowerCase().includes(m))) return "valor de exemplo ou de desenvolvimento (público)";
  if (trivial(v)) return "valor trivial (poucos caracteres diferentes)";
  return null;
}

/** Problema da `APP_ENCRYPTION_KEY` para produção (null = serve): base64 com pelo menos 32 bytes. Nunca devolve o valor. */
export function encryptionKeyProblem(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();   // idem: uma quebra de linha no fim não é chave inválida (trocar a chave perderia os tokens cifrados)
  if (!v) return "ausente";
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(v) || Buffer.from(v, "base64").length < 32) return "formato inválido (esperado 32 bytes em base64)";
  if (trivial(v)) return "valor trivial (poucos caracteres diferentes)";
  return null;
}

/**
 * R-85 (revisão do sistema inteiro, 10/10/2026): em produção o servidor não sobe com segredo ausente, curto ou público — com
 * ele, sessões e permissões assinadas seriam forjáveis. Devolve a mensagem de recusa (a variável e como gerar, nunca o valor)
 * ou null. Ver docs/07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md.
 */
export function productionSecretsError(env: RawEnv = process.env): string | null {
  if (!isProductionRuntime(env)) return null;
  const problems = [["AUTH_SECRET", authSecretProblem(env.AUTH_SECRET)], ["APP_ENCRYPTION_KEY", encryptionKeyProblem(env.APP_ENCRYPTION_KEY)]]
    .filter(([, p]) => p).map(([name, p]) => `  - ${name}: ${p}`);
  if (!problems.length) return null;
  return [
    "[R-85] Produção com segredo fraco ou público: o servidor NÃO vai subir. Troque no ambiente do deploy:",
    ...problems,
    "Gere cada valor com `openssl rand -base64 32` (um valor diferente para cada variável e para cada ambiente). Detalhes: docs/07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md",
  ].join("\n");
}

/**
 * R-52 (decisão do dono, 10/10/2026): em produção o servidor não sobe sem a política de IP — sem ela nenhum limite por IP da
 * loja e do login do painel funciona (`src/lib/client-ip.ts`). Devolve a mensagem de recusa, que diz a variável exata e os
 * valores aceitos, ou null. Ver docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md.
 */
export function clientIpPolicyBootError(env: RawEnv = process.env): string | null {
  if (!isProductionRuntime(env)) return null;
  const raw = env.CLIENT_IP_SOURCE;
  if (raw && IP_POLICIES.includes(raw)) {
    // inválido não sobe — subiria respondendo 500 (`config/env.ts` recusa o valor)
    if (clientIpPolicyValid(env)) return null;
    return `[R-52] Produção com TRUSTED_PROXY_HOPS inválido: o servidor NÃO vai subir. Use um inteiro de 1 a 5 (padrão 1, se vazio) com o número de proxies confiáveis à frente do app (valor atual: ${shown(env.TRUSTED_PROXY_HOPS ?? "")}). Detalhes: docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md`;
  }
  const current = !raw ? "ausente" : raw === "none" ? "none" : shown(raw);
  return [
    `[R-52] Produção sem política de IP: o servidor NÃO vai subir. Defina a variável CLIENT_IP_SOURCE no ambiente do deploy (valor atual: ${current}):`,
    "  - CLIENT_IP_SOURCE=x-forwarded-for — o proxy confiável ACRESCENTA o IP do visitante ao X-Forwarded-For; defina também TRUSTED_PROXY_HOPS (1 a 5, padrão 1) com o número de proxies confiáveis à frente do app;",
    "  - CLIENT_IP_SOURCE=x-real-ip — o proxy confiável SOBRESCREVE o X-Real-IP com o IP do visitante.",
    "Sem isso, nenhum limite por IP da loja e do login do painel funciona. Detalhes: docs/05-seguranca/R-52_PRODUCAO_SEM_POLITICA_IP.md",
  ].join("\n");
}
