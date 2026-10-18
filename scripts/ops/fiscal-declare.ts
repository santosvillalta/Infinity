/**
 * Nota fiscal EMITIDA À MÃO (R-39; docs/07-lancamento/NF_EMITIDA_A_MAO.md §7) — registra, NO SERVIDOR e num TERMINAL, a declaração
 * da decisão do dono, para a trava `FISCAL` da prontidão:
 *   pnpm ops:fiscal-declare --por "<nome de quem responde pela emissão à mão>"
 *   pnpm ops:fiscal-declare --revogar --por "<nome>" [--motivo "<texto>"]      → a trava volta a BLOQUEADO na hora
 * Mostra a decisão e só registra com SIM digitado (sem terminal, recusado em produção — um agente sem terminal não declara). Grava
 * a auditoria `fiscal.manual_invoice.declared` (data de hoje em Brasília + responsável) e mostra as duas linhas do .env.production;
 * a prontidão só aceita a variável que bate com o último registro.
 */
import { db } from "@/lib/db";
import { declarerProblem } from "@/lib/declarations";
import { declareManualInvoice, revokeManualInvoice } from "@/modules/fiscal/manual-invoice-declaration";
import { confirmYes } from "./backup-tty";

function arg(name: string) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] ?? "" : ""; }
const CONFIRM = { envVar: "FISCAL_DECLARE_CONFIRM" };

async function main() {
  const by = arg("--por").trim(), revoke = process.argv.includes("--revogar"), reason = arg("--motivo");
  if (!by) { console.error('Uso: pnpm ops:fiscal-declare --por "<nome>"   (ou: --revogar --por "<nome>" [--motivo "<texto>"])'); return 2; }
  const problem = declarerProblem(by);
  if (problem) { console.error(`Recusado: responsável ${problem}. Informe o nome de quem responde pela emissão à mão.`); return 2; }
  if (revoke) {
    console.log("Revogar a declaração da nota fiscal emitida à mão: a trava FISCAL da prontidão volta a BLOQUEADO na hora");
    console.log("(gatilho de reabertura — deixou de ser MEI, perto do limite, Sebrae/contador contra, ou a emissão não acompanha as vendas).");
    if (!(await confirmYes("Digite SIM para revogar: ", CONFIRM))) { console.error("Cancelado — nada foi registrado."); return 1; }
    await revokeManualInvoice({ by, reason });
    console.log("Revogada (auditoria fiscal.manual_invoice.revoked). Apague FISCAL_MANUAL_INVOICE_DECLARED_AT e _BY do .env.production e reinicie o app.");
    return 0;
  }
  console.log([
    "Declaração da nota fiscal EMITIDA À MÃO (decisão do dono de 15/10/2026 — docs/07-lancamento/NF_EMITIDA_A_MAO.md):",
    "  - a nota é emitida à mão, quando o cliente pede e SEMPRE para comprador com CNPJ;",
    "  - a NF-e automática (Etapa 27) fica para depois do lançamento;",
    "  - o dono acompanha o limite de faturamento do MEI;",
    "  - é uma decisão do dono, ainda sem confirmação do Sebrae ou do contador.",
    `Responsável pela emissão à mão: ${by}`,
  ].join("\n"));
  if (!(await confirmYes("Digite SIM para registrar esta declaração: ", CONFIRM))) { console.error("Cancelado — nada foi registrado."); return 1; }
  const r = await declareManualInvoice({ by });
  console.log("\nDeclaração registrada (auditoria fiscal.manual_invoice.declared). Ponha estas duas linhas no .env.production e reinicie o app:");
  console.log(`FISCAL_MANUAL_INVOICE_DECLARED_AT=${r.declaredAt}`);
  console.log(`FISCAL_MANUAL_INVOICE_DECLARED_BY=${JSON.stringify(r.by)}`);
  return 0;
}

main().then(async (c) => { await db.$disconnect(); process.exit(c); })
  .catch(async (e) => { console.error((e as Error)?.message ?? e); await db.$disconnect(); process.exit(1); });
