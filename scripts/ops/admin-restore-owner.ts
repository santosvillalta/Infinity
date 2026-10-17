/**
 * B3 — 3ª revisão do PR #72 (A-1): DEVOLVER A LOJA AO DONO quando a conta dele foi tomada, desativada ou rebaixada pelo invasor
 * (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.1). Uso (no servidor — em produção,
 * `docker compose -f docker-compose.prod.yml run --rm migrate …`), num terminal INTERATIVO:
 *   pnpm ops:admin-restore-owner <e-mail do dono> "Nome de quem faz — motivo"
 * Numa transação só: desativa TODOS os outros administradores ativos, reativa o dono como administrador com senha provisória nova
 * (mostrada UMA vez, aqui) e 2FA zerado, e encerra todas as sessões do painel. Auditado como sistema (`auth.owner_restored`); a senha
 * nunca vai para a auditoria. É saída do processo: num contêiner com log centralizado ela pode ficar guardada — por isso a troca no
 * 1º acesso é obrigatória.
 */
import { db } from "@/lib/db";
import { serverRestoreOwner } from "@/modules/auth/admin-mfa.service";

async function main() {
  const [email, ...rest] = process.argv.slice(2);
  const by = rest.join(" ");
  if (!email || !by.trim()) {
    console.error('Uso: pnpm ops:admin-restore-owner <e-mail do dono> "<quem faz — motivo>"');
    process.exit(2);
  }
  const r = await serverRestoreOwner(email, by);
  console.log(`Conta ${r.email} restaurada como ADMINISTRADOR: ativa, senha trocada, verificação em duas etapas zerada.`);
  console.log(r.deactivated.length ? `Administradores DESATIVADOS (o dono reativa os legítimos pela tela, com senha provisória e 2FA novos): ${r.deactivated.join(", ")}`
    : "Nenhum outro administrador estava ativo.");
  console.log(`Sessões do painel encerradas: ${r.sessions}. Logins no meio recusados.`);
  console.log(`Senha provisória (anote agora, ela não aparece de novo): ${r.temporaryPassword}`);
  console.log("O dono entra com essa senha, troca por uma nova, ativa o 2FA com o celular dele e confere Usuários (§3.1a do plano).");
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
