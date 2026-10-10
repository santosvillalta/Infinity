/**
 * Guardas de ambiente (Etapa 22). O critério de "produção" (`isProductionRuntime`) mora em `./runtime-env`, sem
 * dependências, para o gancho de inicialização do servidor (R-52) usar a MESMA regra; é reexportado aqui.
 */
import { KNOWN_WEAK_PASSWORDS } from "@/modules/ops/readiness";
import { isProductionRuntime } from "./runtime-env";

export { isProductionRuntime };

/** Adapters de TESTE (e-mail na caixa local, CEP fictício) nunca rodam em produção. Em desenvolvimento, qualquer banco. */
export function assertNotProductionRuntime(what: string, env: Record<string, string | undefined> = process.env) {
  if (isProductionRuntime(env)) throw new Error(`${what} é um script de DESENVOLVIMENTO/TESTE e foi bloqueado em produção (NODE_ENV=production). Nada foi alterado.`);
}

/** Nome do banco da `DATABASE_URL` (sem credenciais), ou null se ausente/ilegível. */
function databaseName(url: string | undefined): string | null {
  if (!url) return null;
  try { return decodeURIComponent(new URL(url).pathname.replace(/^\//, "")) || null; } catch { return null; }
}

/**
 * Scripts de demonstração/fixture (`scripts/dev`, `scripts/e2e`: mexem em preço e estoque, criam equipe com senhas públicas)
 * nunca rodam em produção NEM fora de um banco de teste (R-84): o runtime só olha variáveis que podem estar erradas no
 * servidor; o nome do banco (`*_test`) é a segunda trava. Recusa antes de tocar no banco.
 */
export function assertNotProduction(what: string, env: Record<string, string | undefined> = process.env) {
  assertNotProductionRuntime(what, env);
  const name = databaseName(env.DATABASE_URL);
  if (!name?.endsWith("_test"))
    throw new Error(`${what} só roda em banco de TESTE (nome terminado em _test); a DATABASE_URL aponta para ${name ? `"${name}"` : "nenhum banco (ausente ou ilegível)"}. Nada foi alterado.`);
}

/**
 * Política de senha do painel (única): ao menos 14 caracteres, 3 dos 4 tipos (maiúscula, minúscula,
 * número, símbolo) e fora da lista de senhas conhecidas. Devolve o motivo em português ou null.
 */
export function passwordPolicyError(password: string): string | null {
  const p = password ?? "";
  if (p.length < 14) return "A senha precisa ter pelo menos 14 caracteres.";
  if (p.length > 200) return "A senha é longa demais.";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  if (classes < 3) return "Use ao menos 3 destes tipos: letra maiúscula, letra minúscula, número e símbolo.";
  if (KNOWN_WEAK_PASSWORDS.includes(p)) return "Esta senha é conhecida e não pode ser usada.";
  return null;
}

/** Senha do administrador no seed: em produção precisa seguir a política. */
export function assertStrongAdminPassword(password: string, env: Record<string, string | undefined> = process.env) {
  if (!isProductionRuntime(env)) return;
  if (passwordPolicyError(password))
    throw new Error("SEED_ADMIN_PASSWORD fraca para produção: use ao menos 14 caracteres com 3 tipos (maiúscula, minúscula, número, símbolo) e que não seja senha de desenvolvimento.");
}
