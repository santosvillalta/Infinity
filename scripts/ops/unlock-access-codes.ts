/**
 * R-88 — desbloqueio ANTECIPADO dos códigos de um cliente (antes das 24 h do teto de tentativas erradas).
 * Uso (no servidor, com o MESMO ambiente do app — o segredo do servidor entra na conta):
 *   pnpm ops:unlock-codes cliente@exemplo.com "Nome de quem atendeu" [order_lookup|verify_email|password_reset|quote_access|quote_list]
 * Só com pedido do PRÓPRIO cliente (WhatsApp) e conferência de identidade. Apaga as tentativas erradas e os códigos já
 * emitidos. Para liberar também o ENVIO de códigos (teto diário), rode SEM finalidade. Depois de desbloquear `verify_email`
 * (ou todas), oriente o cliente a entrar com a senha (recebe código novo) ou refazer o cadastro. Auditado
 * (`customer.access_codes_unlocked`) com quem atendeu e o id do cliente, sem o e-mail. "Quem atendeu" é um nome — nunca
 * uma finalidade nem um e-mail (recusado). Ver docs/05-seguranca/R-88_TETO_TENTATIVAS_CODIGO.md.
 */
import { db } from "@/lib/db";
import { clearAccessCodeFailures, PURPOSES, type Purpose } from "@/modules/customers/customer-auth.service";

async function main() {
  const [email, operator, purpose] = process.argv.slice(2);
  if (!email || !operator?.trim() || (purpose && !PURPOSES.includes(purpose as Purpose))) {
    console.error(`Uso: pnpm ops:unlock-codes <e-mail> "<quem atendeu>" [${PURPOSES.join("|")}]`);
    process.exit(2);
  }
  const r = await clearAccessCodeFailures(email, { purpose: purpose as Purpose | undefined, operator });
  console.log(`Desbloqueado (${purpose ?? "todas as finalidades"}): ${r.deletedFailures} tentativa(s) errada(s) e ${r.deletedCodes} código(s) apagados.`);
  if (r.remainingCodes > 0) console.log(`Atenção: ${r.remainingCodes} código(s) de outras finalidades ainda contam no teto diário de envio. Para liberar o envio, rode sem finalidade.`);
  if (!purpose || purpose === "verify_email") console.log("Se o cliente estava confirmando o cadastro: ele entra com a senha (recebe código novo) ou refaz o cadastro.");
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
