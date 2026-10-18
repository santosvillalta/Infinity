/**
 * Nota fiscal EMITIDA À MÃO (R-39; docs/07-lancamento/NF_EMITIDA_A_MAO.md §7 e §8) — registra, NO SERVIDOR e num TERMINAL, a
 * declaração da decisão do dono, para a trava `FISCAL` da prontidão:
 *   pnpm ops:fiscal-declare --por "<nome de quem responde pela emissão à mão>"            → digite DECLARO
 *   pnpm ops:fiscal-declare --revogar --por "<nome>" [--motivo "<texto>"]                 → digite REVOGAR (volta a travar na hora)
 * A lógica (opções, palavra por ação, ensaio só em banco _test) mora em `fiscal-declare-cli.ts`, testada de ponta a ponta.
 */
import { db } from "@/lib/db";
import { runFiscalDeclare } from "./fiscal-declare-cli";

runFiscalDeclare(process.argv.slice(2)).then(async (c) => { await db.$disconnect(); process.exit(c); })
  .catch(async (e) => { console.error((e as Error)?.message ?? e); await db.$disconnect(); process.exit(1); });
