/**
 * B1 (R-02) — BREAK-GLASS: redefine a verificação em duas etapas de uma conta do painel quando NÃO há outro administrador para
 * fazer isso pela tela Usuários (ex.: o único administrador perdeu o celular E os códigos de recuperação).
 * Uso (no servidor, com o MESMO ambiente do app e acesso ao banco):
 *   pnpm ops:admin-reset-2fa admin@dominio.com.br "Nome de quem faz — motivo"
 * Efeito (o mesmo da tela Usuários): apaga o segredo e os códigos de recuperação, encerra TODAS as sessões da conta e audita como
 * sistema (`auth.mfa.reset_breakglass`, com o nome informado). Não dá acesso a ninguém: no próximo login a pessoa entra com a senha
 * e ativa o 2FA de novo (administrador: ativação obrigatória). Ver docs/05-seguranca/R-02_2FA_PAINEL.md e o plano de emergência.
 */
import { db } from "@/lib/db";
import { breakGlassResetMfa } from "@/modules/auth/admin-mfa.service";

async function main() {
  const [email, by] = process.argv.slice(2);
  if (!email || !by?.trim()) {
    console.error('Uso: pnpm ops:admin-reset-2fa <e-mail da conta do painel> "<quem faz — motivo>"');
    process.exit(2);
  }
  await breakGlassResetMfa(email, by);
  console.log("Verificação em duas etapas redefinida: sessões encerradas. No próximo login, a pessoa entra com a senha e ativa de novo.");
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
