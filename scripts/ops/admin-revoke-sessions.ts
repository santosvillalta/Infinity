/**
 * B3 — EMERGÊNCIA: encerra TODAS as sessões abertas do painel, de todas as pessoas (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.1).
 * Uso (no servidor, com o MESMO ambiente do app e acesso ao banco):
 *   pnpm ops:admin-revoke-sessions "Nome de quem faz — motivo"
 * Todo mundo (inclusive quem invadiu) sai do painel na próxima página que abrir e entra de novo com senha e código. Auditado como
 * sistema (`auth.sessions.revoked_all`, com o nome informado e quantas sessões). Pelo painel: Usuários → Emergência (administrador).
 */
import { db } from "@/lib/db";
import { revokeAllAdminSessions } from "@/modules/auth/admin-sessions.service";

async function main() {
  const by = process.argv.slice(2).join(" ");
  if (!by.trim()) {
    console.error('Uso: pnpm ops:admin-revoke-sessions "<quem faz — motivo>"');
    process.exit(2);
  }
  const n = await revokeAllAdminSessions({ by });
  console.log(`${n === 1 ? "1 sessão encerrada" : `${n} sessões encerradas`}. Todos entram de novo no painel com senha e código.`);
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
