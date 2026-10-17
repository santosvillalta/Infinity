/**
 * B3 — 2ª revisão do PR #72 (N-1): desativar ou reativar uma conta do painel PELO SERVIDOR, quando o invasor criou um administrador
 * ou desativou o dono (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.1 e §3.1a).
 * Uso (no servidor — em produção, `docker compose -f docker-compose.prod.yml run --rm migrate …`):
 *   pnpm ops:admin-deactivate <e-mail> "Nome de quem faz — motivo"
 *   pnpm ops:admin-reactivate <e-mail> "Nome de quem faz — motivo"
 * Desativar encerra as sessões e os logins no meio da pessoa; não desativa o último administrador ativo. Auditado como sistema.
 */
import { db } from "@/lib/db";
import { serverSetUserActive } from "@/modules/users/users.service";

async function main() {
  const [mode, email, by] = process.argv.slice(2);
  const nome = mode === "off" ? "ops:admin-deactivate" : "ops:admin-reactivate";
  if ((mode !== "on" && mode !== "off") || !email || !by?.trim()) {
    console.error(`Uso: pnpm ${nome} <e-mail da conta do painel> "<quem faz — motivo>"`);
    process.exit(2);
  }
  const r = await serverSetUserActive(email, mode === "on", by);
  console.log(r.active ? `Conta ${r.email} REATIVADA. A pessoa entra com a senha dela (e o código, se tiver 2FA).`
    : `Conta ${r.email} DESATIVADA: sessões encerradas e logins no meio recusados. Ela não entra mais até ser reativada.`);
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
