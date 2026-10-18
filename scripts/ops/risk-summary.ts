/**
 * `pnpm risk:summary` — resumo do RISK_REGISTER por severidade, GERADO das linhas (não contado à mão; regras em
 * `scripts/ops/risk-register.ts` e no topo do próprio registro). Sai com código 1 se alguma linha estiver fora do formato.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseRiskRegister, renderSummary, summarize } from "./risk-register";

const file = path.resolve(process.cwd(), "docs/06-riscos-e-bugs/RISK_REGISTER.md");
const { rows, problems } = parseRiskRegister(readFileSync(file, "utf8"));
console.log(renderSummary(summarize(rows)));
const last = rows.reduce((m, r) => Math.max(m, r.num), 0);
console.log(`Maior número usado: R-${last}. Número novo só com reserva da coordenação (docs/06-riscos-e-bugs/RESERVAS.md).`);
if (problems.length) {
  console.error(`\n${problems.length} linha(s) fora do formato:`);
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
