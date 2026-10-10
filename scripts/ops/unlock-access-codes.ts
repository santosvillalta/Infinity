/**
 * R-88 — desbloqueio ANTECIPADO dos códigos de um cliente (antes das 24 h do teto de tentativas erradas).
 * Uso (no servidor, com o MESMO ambiente do app — o segredo do servidor entra na conta):
 *   pnpm ops:unlock-codes cliente@exemplo.com [order_lookup|verify_email|password_reset|quote_access|quote_list]
 * Só com pedido do PRÓPRIO cliente (WhatsApp) e conferência de identidade. Auditado (`customer.access_codes_unlocked`),
 * sem o e-mail. Ver docs/05-seguranca/R-88_TETO_TENTATIVAS_CODIGO.md.
 */
import { db } from "@/lib/db";
import { clearAccessCodeFailures, type Purpose } from "@/modules/customers/customer-auth.service";

const PURPOSES: Purpose[] = ["order_lookup", "verify_email", "password_reset", "quote_access", "quote_list"];

async function main() {
  const [email, purpose] = process.argv.slice(2);
  if (!email || (purpose && !PURPOSES.includes(purpose as Purpose))) {
    console.error(`Uso: pnpm ops:unlock-codes <e-mail> [${PURPOSES.join("|")}]`);
    process.exit(2);
  }
  const deleted = await clearAccessCodeFailures(email, purpose as Purpose | undefined);
  console.log(`Tentativas erradas apagadas: ${deleted} (${purpose ?? "todas as finalidades"}).`);
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
