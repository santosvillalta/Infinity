/**
 * B3 — 3ª revisão do PR #72 (A-1): DEVOLVER A LOJA AO DONO quando a conta dele foi tomada, desativada ou rebaixada pelo invasor
 * (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.1). Uso (no servidor — em produção, com o app PARADO,
 * `docker compose -f docker-compose.prod.yml run --rm --build migrate …`), num terminal INTERATIVO:
 *   pnpm ops:admin-restore-owner <e-mail do dono> "Nome de quem faz — motivo"
 * Antes de rodar, mostra a conta-alvo (criada em, por quem, último acesso, papéis), avisa sinais de sósia e pede o e-mail DE NOVO
 * (4ª revisão, B4-9). Sem terminal interativo, recusa — a não ser com `--confirmar <e-mail>` (ensaio num banco `_test`; B4-2).
 * Numa transação só: desativa TODAS as outras contas ativas do painel (M4-2), reativa o dono como administrador com senha provisória
 * nova (mostrada UMA vez, aqui) e 2FA zerado, e encerra todas as sessões do painel. Auditado como sistema (`auth.owner_restored`); a
 * senha nunca vai para a auditoria. É saída do processo: num contêiner com log centralizado ela pode ficar guardada — por isso a troca
 * no 1º acesso é obrigatória e o prazo é curto (15 minutos; senão, rode de novo).
 */
import { createInterface } from "node:readline/promises";
import { db } from "@/lib/db";
import { STORE_TIMEZONE } from "@/lib/dates";
import { serverRestoreOwner } from "@/modules/auth/admin-mfa.service";
import { accountKey } from "@/modules/auth/auth.service";
import { serverAccountPreview } from "@/modules/users/users.service";
import { termSafe } from "@/modules/ops/security-audit";

const when = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: STORE_TIMEZONE, dateStyle: "short", timeStyle: "short" }) : "nunca");

/** `--confirmar <e-mail>` ou `--confirmar=<e-mail>` (só para o ensaio); o resto é "e-mail" + "quem — motivo". */
function parseArgs(argv: string[]) {
  const rest: string[] = []; let confirm: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--confirmar") { confirm = argv[++i] ?? ""; continue; }
    if (a.startsWith("--confirmar=")) { confirm = a.slice("--confirmar=".length); continue; }
    rest.push(a);
  }
  const [email, ...by] = rest;
  return { email: email ?? "", by: by.join(" "), confirm };
}

async function main() {
  const { email, by, confirm } = parseArgs(process.argv.slice(2));
  if (!email || !by.trim()) {
    console.error('Uso: pnpm ops:admin-restore-owner <e-mail do dono> "<quem faz — motivo>"');
    process.exit(2);
  }
  // 4ª revisão (B4-9): a conta-alvo À VISTA antes de qualquer mudança — e-mail digitado errado ou sósia do invasor param aqui
  const pv = await serverAccountPreview(email);
  console.log(`Conta-alvo: ${termSafe(pv.email, 80)} (${termSafe(pv.name, 60)})`);
  console.log(`  papéis: ${pv.roles.join(", ") || "nenhum"} · ${pv.isActive ? "ativa" : "INATIVA"} · criada em ${when(pv.createdAt)} ${pv.createdBy ? `por ${termSafe(pv.createdBy, 80)}` : "(sem registro de criação no painel)"} · último acesso ${when(pv.lastLoginAt)}`);
  for (const w of pv.warnings) console.log(`  ATENÇÃO: ${w.toUpperCase()} — confira se é mesmo a conta do dono (sósia de e-mail: l/1, rn/m).`);
  let typed = confirm;
  if (typed === null) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error("Recusado: rode num terminal interativo (o `docker compose … run --rm …` abre um) para conferir a conta e ver a senha só na tela.");
      process.exit(2);
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    typed = await rl.question("Digite o e-mail do dono DE NOVO para confirmar: ");
    rl.close();
  }
  if (accountKey(typed) !== pv.email) {
    console.error("Recusado: o e-mail digitado não confere com a conta-alvo. Nada foi alterado.");
    process.exit(2);
  }
  const r = await serverRestoreOwner(pv.email, by);
  console.log(`Conta ${r.email} restaurada como ADMINISTRADOR: ativa, senha trocada, verificação em duas etapas zerada.`);
  if (r.deactivatedDetail.length) {
    console.log("Contas DESATIVADAS (todas as outras ativas). O dono reativa a equipe legítima pela tela Usuários — a tela exige, antes,");
    console.log("\"Gerar senha provisória\" e \"Redefinir 2 etapas\" de cada uma (o invasor pode ter trocado as delas):");
    for (const d of r.deactivatedDetail) console.log(`  - ${termSafe(d.email, 80)} (${d.roles.join(", ") || "sem papel"})`);
  } else console.log("Nenhuma outra conta estava ativa.");
  console.log(`Sessões do painel encerradas: ${r.sessions}. Logins no meio recusados.`);
  console.log(`Senha provisória (anote agora, ela não aparece de novo): ${r.temporaryPassword}`);
  console.log("Entregue ao dono AGORA. Se ele não entrar em 15 minutos, rode este comando de novo: vale só a senha da ÚLTIMA execução.");
  console.log("O dono entra com essa senha, troca por uma nova, ativa o 2FA com o celular dele e confere Usuários (§3.1a do plano).");
  console.log("Avise a equipe: as contas foram desativadas de propósito. Cada pessoa volta uma por vez, depois de conferir a auditoria,");
  console.log("com senha provisória nova e o 2FA refeito (§3.1 do plano).");
  console.log("Se o app foi parado para o comando (§3.0), suba-o de novo agora.");
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
