/**
 * B3 — 2ª revisão do PR #72 (N-1): desativar ou reativar uma conta do painel PELO SERVIDOR (docs/07-lancamento/PLANO_DE_EMERGENCIA.md
 * §3.1 e §3.1a).
 * Uso (no servidor — em produção, `docker compose -f docker-compose.prod.yml run --rm migrate …`):
 *   pnpm ops:admin-deactivate <e-mail> "Nome de quem faz — motivo"
 *   pnpm ops:admin-reactivate <e-mail> "Nome de quem faz — motivo"
 * Desativar encerra as sessões e os logins no meio da pessoa. 3ª revisão (A-1): desativa também o ÚLTIMO administrador ativo (a conta
 * do invasor não se protege atrás da trava) e, nesse caso, manda restaurar o dono. Auditado como sistema.
 */
import { db } from "@/lib/db";
import { serverSetUserActive } from "@/modules/users/users.service";

async function main() {
  // 3ª revisão (B-8): "quem — motivo" sem aspas não perde palavras — junta o resto da linha
  const [mode, email, ...rest] = process.argv.slice(2);
  const by = rest.join(" ");
  const nome = mode === "off" ? "ops:admin-deactivate" : "ops:admin-reactivate";
  if ((mode !== "on" && mode !== "off") || !email || !by.trim()) {
    console.error(`Uso: pnpm ${nome} <e-mail da conta do painel> "<quem faz — motivo>"`);
    process.exit(2);
  }
  const r = await serverSetUserActive(email, mode === "on", by);
  if (r.active) {
    console.log(`Conta ${r.email} REATIVADA. Atenção: ela entra com a senha e o 2FA que a conta tem AGORA.`);
    console.log("Se o invasor pode ter mexido nessa conta, não use a reativação: para o dono, `pnpm ops:admin-restore-owner`; para outra pessoa, o dono gera senha provisória e redefine o 2FA dela pelo painel antes.");
  } else {
    console.log(`Conta ${r.email} DESATIVADA: sessões encerradas e logins no meio recusados. Ela não entra mais até ser reativada.`);
    if (r.activeAdminsLeft === 0) console.log("Nenhum administrador ativo agora. Restaure o dono: `pnpm ops:admin-restore-owner <e-mail do dono> \"<quem — motivo>\"`.");
  }
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
