/**
 * SEC-01 — prova de DURABILIDADE da validação de código de orçamento (revisão 7d191cc). Roda SÓ contra um cluster
 * PostgreSQL DESCARTÁVEL (banco `_test`, diretório próprio) — derruba o servidor com `pg_ctl stop -m immediate` (queda
 * sem checkpoint: o que não estava no WAL em disco se perde) logo DEPOIS que a validação devolve resposta, isto é, no
 * ponto em que a action grava o cookie. Quem orquestra (subir, reiniciar, conferir, julgar) é `run.sh`.
 * Saída (stdout, última linha): só `{"quoteId":"…"}` — nada de e-mail ou código. Qualquer falha → código de saída ≠ 0.
 * Funciona contra o código de qualquer revisão com `requestQuoteAccessCode(…, { ip })` e `settleQuoteCodeIssuesForTests`
 * (a partir de da32f7e): os imports `@/…` resolvem no código testado pelo tsconfig dele (`run.sh --rev`).
 * Uso: tsx crash-check.ts <consumo|tentativas>   (env: DATABASE_URL, SEC01_PGDATA, SEC01_PGBIN, SEC01_PGUSER)
 */
import { execFileSync } from "node:child_process";
import { db } from "@/lib/db";
import * as Auth from "@/modules/customers/customer-auth.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";

const mode = process.argv[2];
const { DATABASE_URL = "", SEC01_PGDATA = "", SEC01_PGBIN = "", SEC01_PGUSER = "postgres" } = process.env;
if (!/_test(\?|$)/.test(DATABASE_URL) || !SEC01_PGDATA || !SEC01_PGBIN) throw new Error("recusado: só banco _test em cluster descartável (SEC01_PGDATA/SEC01_PGBIN)");
const crash = () => execFileSync("su", [SEC01_PGUSER, "-c", `${SEC01_PGBIN}/pg_ctl -D ${SEC01_PGDATA} stop -m immediate`], { stdio: "ignore" });

async function main() {
  const sent: string[] = [];
  setEmailSenderForTests({ id: "t", isConfigured: () => true, send: async (m) => { sent.push(m.text); return { id: null }; } });
  const email = `duravel.${Date.now()}@exemplo.com`;
  const q = await db.quote.create({ data: { name: "Durabilidade", email, phone: "11999999999", status: "sent", sentAt: new Date(), validUntil: new Date(Date.now() + 86_400_000) } });
  const numero = String(q.number);
  await Auth.requestQuoteAccessCode({ quoteNumber: numero, email }, { ip: null });
  await Auth.settleQuoteCodeIssuesForTests();
  const code = /\b(\d{6})\b/.exec(sent.at(-1) ?? "")?.[1];
  if (!code) throw new Error("código não emitido");
  if (mode === "consumo") {
    const r = await Auth.verifyQuoteAccessCode({ quoteNumber: numero, email, code }, { ip: null });
    if (!r.ok) throw new Error("validação não confirmou");
    crash();                                                  // ← aqui a action gravaria o cookie
  } else if (mode === "tentativas") {
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) if ((await Auth.verifyQuoteAccessCode({ quoteNumber: numero, email, code: wrong }, { ip: null })).ok) throw new Error("código errado aceito");
    crash();
  } else throw new Error("modo: consumo | tentativas");
  console.log(JSON.stringify({ quoteId: q.id }));
  process.exit(0);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
