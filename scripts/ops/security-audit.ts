/**
 * B3 — resumo da auditoria de SEGURANÇA de um período (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.5). Só leitura.
 * Uso (no servidor, com o MESMO ambiente do app):
 *   pnpm ops:security-audit                 (últimas 24 horas)
 *   pnpm ops:security-audit --horas 72
 *   pnpm ops:security-audit --desde 2026-10-15 [--ate 2026-10-16]
 * Mostra contagens por ação (entradas no painel, contas/2FA/sessões, dinheiro, loja/integrações) e as últimas ocorrências; nunca
 * segredo, código, token ou hash.
 */
import { db } from "@/lib/db";
import { formatSecurityAudit, securityAuditSummary } from "@/modules/ops/security-audit";

function arg(name: string) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }
function day(v: string | undefined, end = false) {
  if (!v) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { console.error(`Data inválida: ${v} (use AAAA-MM-DD)`); process.exit(2); }
  return new Date(`${v}T${end ? "23:59:59" : "00:00:00"}-03:00`);
}

async function main() {
  const horas = arg("--horas");
  if (horas && !/^\d{1,4}$/.test(horas)) { console.error("--horas precisa ser um número (ex.: 72)"); process.exit(2); }
  const since = day(arg("--desde")) ?? new Date(Date.now() - Number(horas ?? 24) * 3_600_000);
  const until = day(arg("--ate"), true);
  console.log(formatSecurityAudit(await securityAuditSummary({ since, until })));
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); }).finally(() => db.$disconnect());
