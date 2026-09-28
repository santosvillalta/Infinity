/**
 * Guardas de ambiente (Etapa 22). "Produção" = NODE_ENV=production E APP_ENV diferente de "test"/"e2e"/"development".
 * O build/`next start` de E2E roda com NODE_ENV=production, por isso APP_ENV desambigua.
 */
import { KNOWN_WEAK_PASSWORDS } from "@/modules/ops/readiness";

export function isProductionRuntime(env: Record<string, string | undefined> = process.env) {
  return env.NODE_ENV === "production" && !["test", "e2e", "development", "staging-demo"].includes(env.APP_ENV ?? "");
}

/** Scripts de demonstração/fixture nunca rodam em produção. */
export function assertNotProduction(what: string, env: Record<string, string | undefined> = process.env) {
  if (isProductionRuntime(env)) throw new Error(`${what} é um script de DESENVOLVIMENTO/TESTE e foi bloqueado em produção (NODE_ENV=production). Nada foi alterado.`);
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
