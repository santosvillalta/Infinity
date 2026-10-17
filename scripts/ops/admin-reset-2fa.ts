/**
 * B1 (R-02) — BREAK-GLASS: troca a SENHA e redefine a verificação em duas etapas de uma conta do painel quando NÃO há outro
 * administrador para fazer isso pela tela Usuários (ex.: o único administrador perdeu o celular E os códigos, ou a conta foi tomada).
 * Uso (no servidor, com o MESMO ambiente do app e acesso ao banco):
 *   pnpm ops:admin-reset-2fa admin@dominio.com.br "Nome de quem faz — motivo"
 * Efeito, numa transação: senha provisória nova (mostrada UMA vez, aqui no terminal), troca obrigatória no próximo acesso, apaga o
 * segredo e os códigos de recuperação, encerra TODAS as sessões da conta e audita como sistema
 * (`auth.mfa.reset_breakglass`, com o nome informado; a senha nunca vai para a auditoria). Rode num terminal INTERATIVO: num
 * contêiner com log centralizado, a saída pode ficar guardada — por isso a troca no 1º acesso é obrigatória (2ª revisão do #69, N-10).
 * Ver docs/05-seguranca/R-02_2FA_PAINEL.md e o plano de emergência.
 */
import { db } from "@/lib/db";
import { breakGlassResetMfa } from "@/modules/auth/admin-mfa.service";

async function main() {
  // 3ª revisão do #72 (B-8): "quem — motivo" sem aspas não perde palavras — junta o resto da linha
  const [email, ...rest] = process.argv.slice(2);
  const by = rest.join(" ");
  if (!email || !by.trim()) {
    console.error('Uso: pnpm ops:admin-reset-2fa <e-mail da conta do painel> "<quem faz — motivo>"');
    process.exit(2);
  }
  const { temporaryPassword } = await breakGlassResetMfa(email, by);
  // revisão do #69 (P-5) e do #72 (ALTA 1): a senha também foi trocada — mostrada UMA vez, aqui no terminal; nunca vai para a
  // auditoria. É saída do processo: num contêiner com log centralizado ela pode ficar guardada (cabeçalho; 3ª revisão, R3-9)
  console.log("Verificação em duas etapas redefinida e SENHA trocada: sessões encerradas.");
  console.log(`Senha provisória (anote agora, ela não aparece de novo): ${temporaryPassword}`);
  console.log("No próximo login a pessoa entra com essa senha, troca por uma nova e ativa a verificação em duas etapas com o celular dela.");
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
