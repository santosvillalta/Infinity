/**
 * Hash de senha — ÚNICA implementação do projeto (painel e conta do cliente): Argon2id (`@node-rs/argon2`, algoritmo
 * padrão da lib) com os parâmetros abaixo (perfil OWASP: 19 MiB, 2 iterações, 1 via). Nunca SHA simples, MD5 nem
 * criptografia reversível. Senha nem hash vão para log/auditoria/analytics.
 */
import { hash, verify } from "@node-rs/argon2";

export const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** Hash inválido/corrompido conta como senha errada (nunca lança). */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password).catch(() => false);
}

// hash calculado uma vez, usado só para igualar o tempo de resposta quando a conta não existe (evita enumeração)
let cachedDummy: Promise<string> | null = null;
export async function spendPasswordTime(password: string): Promise<false> {
  await verify(await (cachedDummy ??= hash(crypto.randomUUID(), ARGON2_OPTIONS)), password).catch(() => false);
  return false;
}
