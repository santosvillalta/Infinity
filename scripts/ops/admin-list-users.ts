/**
 * B3 — 3ª revisão do PR #72 (M-1): a lista de contas do painel PELO SERVIDOR, para achar a conta que o invasor criou, promoveu ou
 * desativou (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.1a e §3.5). Só LEITURA.
 * Uso (no servidor — em produção, `docker compose -f docker-compose.prod.yml run --rm migrate …`):
 *   pnpm ops:admin-list-users
 * Mostra e-mail, nome, papéis, ativo, 2FA, criado em, quem criou, último acesso, troca de senha pendente, senha trocada em e sessões
 * abertas (4ª revisão, B4-4). Nunca senha, hash, segredo ou código.
 */
import { db } from "@/lib/db";
import { STORE_TIMEZONE } from "@/lib/dates";
import { serverListUsers } from "@/modules/users/users.service";
import { termSafe } from "@/modules/ops/security-audit";

const when = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: STORE_TIMEZONE, dateStyle: "short", timeStyle: "short" }) : "nunca");

async function main() {
  const rows = await serverListUsers();
  console.log(`Contas do painel (${rows.length}) — horário de Brasília`);
  for (const u of rows) {
    console.log(`  ${u.isActive ? "ATIVA   " : "inativa "} ${termSafe(u.email, 80)}  ${termSafe(u.name, 60)}`);
    console.log(`           papéis: ${u.roles.join(", ") || "nenhum"} · 2FA: ${u.mfaEnabled ? "ativo" : "não"} · criada em ${when(u.createdAt)} ${u.createdBy ? `por ${termSafe(u.createdBy, 80)}` : "(sem registro de criação no painel)"} · último acesso ${when(u.lastLoginAt)}`);
    console.log(`           senha trocada em ${when(u.passwordChangedAt)}${u.mustChangePassword ? " (provisória: troca pendente)" : ""} · sessões abertas: ${u.openSessions}`);
  }
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
