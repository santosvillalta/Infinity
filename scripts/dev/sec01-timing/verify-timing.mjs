/**
 * SEC-01 / revisão 0acd5dd, item 2 — mede a action REAL de validar código (POST Server Action em /orcamento, build de
 * produção, banco _test). Quotas reais: o servidor roda com CLIENT_IP_SOURCE=x-forwarded-for (o harness faz o papel do
 * proxy) e cada requisição sai de um IP distinto, como um atacante distribuído; nenhum limite é desligado.
 * Casos (amostra fresca por requisição, ordem embaralhada): A inexistente · B existente/e-mail errado · C correto sem código
 * ativo · D correto com código errado · E expirado · F consumido · G esgotado (5 tentativas).
 * SÓ banco `_test` e servidor local (recusa outra coisa). Passo a passo e resultados: docs/05-seguranca/SEC-01_ORCAMENTO_PUBLICO.md §5.
 * Uso: node scripts/dev/sec01-timing/verify-timing.mjs <actionId> <N> <saida.json>   (análise: stats.py <saida.json>)
 */
import { createHmac, randomInt } from "node:crypto";
import { writeFileSync } from "node:fs";
import pg from "pg";
const { Client } = pg;
const [actionId, N = "200", out] = process.argv.slice(2);
const BASE = "http://localhost:3200", SECRET = process.env.AUTH_SECRET;
const hash = (email, quoteId, code) => createHmac("sha256", SECRET).update(`quote_access|${email}|${quoteId}|${code}`).digest("hex");
const CASES = ["A", "B", "C", "D", "E", "F", "G"];
if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) { console.error("recusado: DATABASE_URL precisa ser um banco _test"); process.exit(1); }
if (process.env.NODE_ENV === "production" && process.env.APP_ENV !== "e2e") { console.error("recusado: ambiente de produção"); process.exit(1); }
(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
  const n = Number(N); const plan = [];
  const tag = Date.now().toString(36);
  for (let i = 0; i < n + 20; i++) for (const c of CASES) plan.push(c);
  for (let i = plan.length - 1; i > 0; i--) { const j = randomInt(i + 1); [plan[i], plan[j]] = [plan[j], plan[i]]; }
  const samples = Object.fromEntries(CASES.map((c) => [c, []]));
  let k = 0;
  for (const c of plan) {
    k++;
    const email = `med.${tag}.${k}@exemplo.com`; let numero = String(900000000 + k), code = "123456";
    if (c !== "A") {
      const q = (await db.query(`INSERT INTO quotes (id,name,email,phone,status,source,kind,updated_at,valid_until) VALUES (gen_random_uuid(),'Medição',$1,'11999999999','sent','site','products',now(),now()+interval '5 days') RETURNING id, number`, [email])).rows[0];
      numero = String(q.number);
      const good = String(randomInt(0, 1e6)).padStart(6, "0"); code = good === "000000" ? "111111" : "000000";
      const row = { D: [0, "now()+interval '10 min'", "NULL"], E: [0, "now()-interval '1 min'", "NULL"], F: [0, "now()+interval '10 min'", "now()"], G: [5, "now()+interval '10 min'", "now()"] }[c];
      if (row) await db.query(`INSERT INTO customer_access_codes (email,purpose,quote_id,code_hash,attempts,expires_at,consumed_at) VALUES ($1,'quote_access',$2,$3,$4,${row[1]},${row[2]})`, [email, q.id, hash(email, q.id, good), row[0]]);
    }
    const sendEmail = c === "B" ? `outra.${tag}.${k}@exemplo.com` : email;
    const ip = `10.${(k >> 16) & 255}.${(k >> 8) & 255}.${k & 255}`;
    const t0 = process.hrtime.bigint();
    const r = await fetch(`${BASE}/orcamento`, { method: "POST", headers: { "next-action": actionId, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component",
      origin: BASE, "x-forwarded-for": ip }, body: JSON.stringify([numero, sendEmail, code]) });
    const body = await r.text();
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (!/Código inválido ou expirado/.test(body)) throw new Error(`caso ${c}: resposta inesperada (${r.status}) ${body.slice(-160)}`);
    samples[c].push(ms);
  }
  await db.end();
  for (const c of CASES) samples[c] = samples[c].slice(20);   // aquecimento
  writeFileSync(out, JSON.stringify(samples));
  console.log("ok", Object.fromEntries(CASES.map((c) => [c, samples[c].length])));
})().catch((e) => { console.error(e.message); process.exit(1); });
