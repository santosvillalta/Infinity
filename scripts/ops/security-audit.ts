/**
 * B3 — resumo da auditoria de SEGURANÇA de um período (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.5). Só leitura.
 * Uso (no servidor, com o MESMO ambiente do app — em produção, `docker compose -f docker-compose.prod.yml run --rm migrate …`):
 *   pnpm ops:security-audit                 (últimas 24 horas)
 *   pnpm ops:security-audit --horas 72
 *   pnpm ops:security-audit --desde 2026-10-15 [--ate 2026-10-16]
 *   … [--limite 20]                         (últimas ocorrências de CADA ação; padrão 5)
 *   … [--acao user.created]                 (só uma ação; padrão 50 ocorrências)
 * Mostra contagens por ação (entradas no painel, tentativas erradas, contas/2FA/sessões, dinheiro, anomalias de pagamento,
 * preços/cupons/frete/orçamentos, catálogo/pedidos/conversas, loja/integrações) e as últimas ocorrências de cada ação, com a conta-alvo
 * nas ações de conta; nunca segredo, código, token ou hash.
 */
import { db } from "@/lib/db";
import { formatSecurityAudit, parseAuditPeriod, securityAuditSummary } from "@/modules/ops/security-audit";

async function main() {
  const p = parseAuditPeriod(process.argv.slice(2));
  if ("error" in p) { console.error(p.error); process.exit(2); }
  console.log(formatSecurityAudit(await securityAuditSummary(p)));
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
