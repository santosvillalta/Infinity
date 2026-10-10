/**
 * Segredo do servidor para HMAC e assinatura de permissões guardadas em cookie (R-71: pedidos sem conta).
 * Sem dependências de domínio DE PROPÓSITO: o controle de acesso de pedidos fica no caminho de pagamentos e da
 * prontidão (`ops/readiness`); importar `customer-auth.service` de lá criava import circular.
 */
import { createHmac, randomBytes } from "node:crypto";
import { env } from "@config/env";

let processKey: string | null = null;

/** Em produção AUTH_SECRET/APP_ENCRYPTION_KEY são obrigatórios (config/env); em dev sem eles, chave do processo. */
export function serverSecret(): string {
  return env.AUTH_SECRET ?? env.APP_ENCRYPTION_KEY ?? (processKey ??= randomBytes(32).toString("hex"));
}

/** Assinatura de uma permissão. Rótulo `grant|` distinto dos códigos de acesso → nunca colide com um hash de código. */
export const accessGrantMac = (payload: string) => createHmac("sha256", serverSecret()).update(`grant|${payload}`).digest("base64url");
