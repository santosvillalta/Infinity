// Capturas do B-10 — servidor local de TESTE (porta 3241, suíte main, e-mail na caixa de saída local).
// Painel: aviso enviado + "Avisar pelo WhatsApp"; aviso que falhou; telefone estrangeiro (sem botão). E-mails: "pronto" e
// "atualizado" (o HTML real da caixa de saída). Uso: node shots-b10.cjs <saída> <repo>   (NODE_PATH = node_modules)
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("@playwright/test");
const [out, repo] = process.argv.slice(2);
const BASE = "http://localhost:3241";
const accounts = fs.readFileSync(`${repo}/scripts/e2e/accounts.ts`, "utf8");
const adminPass = /admin:\s*\{\s*email:\s*"admin@infinity\.local",\s*password:\s*"([^"]+)"/.exec(accounts)[1];
const env = { ...process.env, DATABASE_URL: "postgresql://infinity:infinity@localhost:5442/infinity_store_test", APP_ENV: "e2e", EMAIL_TRANSPORT: "outbox", NEXT_PUBLIC_SITE_URL: BASE };
const fx = (...args) => JSON.parse(execFileSync(process.execPath, [`${repo}/node_modules/tsx/dist/cli.mjs`, "--tsconfig", `${repo}/tsconfig.json`, `${__dirname}/cap-b10.ts`, ...args],
  { cwd: repo, env, encoding: "utf8" }).trim().split("\n").pop());
const outbox = path.join(repo, "storage/dev-outbox");
const mailFor = (to, subjectStart) => fs.readdirSync(outbox).filter((f) => f.endsWith(".json")).sort().reverse()
  .map((f) => JSON.parse(fs.readFileSync(path.join(outbox, f), "utf8"))).find((m) => m.to === to && m.subject.startsWith(subjectStart));

async function adminPage(browser, viewport) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage();
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', "admin@infinity.local"); await page.fill('input[type="password"]', adminPass);
  await Promise.all([page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120000 }), page.press('input[type="password"]', "Enter")]);
  return { ctx, page };
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const ok = fx("ready", "cliente.b10@exemplo.com", "Maria Souza", "(11) 95555-6666");
  const upd = fx("ready", "cliente.b10.atualizado@exemplo.com", "João Lima", "(21) 98888-7777"); fx("resend", upd.id);
  const fail = fx("ready", "cliente.b10.falha@exemplo.com", "Ana Reis", "(31) 97777-6666"); fx("fail", fail.id);
  const foreign = fx("ready", "cliente.b10.exterior@exemplo.com", "Peter Jones", "+1 415 555 0100");
  console.log(`notices: pronto=${JSON.stringify(ok.notice)} exterior=${JSON.stringify(foreign.notice)}`);
  const browser = await chromium.launch();
  for (const [label, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]]) {
    const { ctx, page } = await adminPage(browser, viewport);
    for (const [name, q] of [["1-enviado-com-whatsapp", ok], ["2-reenviado-atualizado", upd], ["3-aviso-falhou", fail], ["4-telefone-exterior", foreign]]) {
      await page.goto(`${BASE}/admin/orcamentos/${q.id}`); await page.waitForLoadState("networkidle");
      const box = page.getByTestId("aviso-cliente"); await box.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/painel-${name}-${label}.png` });
      if (label === "computador") {
        console.log(`${name}: ${(await box.innerText()).replace(/\s+/g, " ")}`);
        const href = await box.getByRole("link", { name: "Avisar pelo WhatsApp" }).getAttribute("href").catch(() => null);
        console.log(`  href: ${href ? decodeURIComponent(href) : "(sem botão)"}`);
      }
    }
    await ctx.close();
  }
  // e-mails: o HTML real da caixa de saída, no computador e no celular
  for (const [name, to, subj] of [["5-email-pronto", "cliente.b10@exemplo.com", "Seu orçamento"], ["6-email-atualizado", "cliente.b10.atualizado@exemplo.com", `Seu orçamento ${upd.number} foi atualizado`]]) {
    const m = mailFor(to, subj);
    console.log(`${name}: assunto="${m.subject}" | texto=${m.text.replace(/\s+/g, " ")}`);
    for (const [label, viewport] of [["computador", { width: 900, height: 700 }], ["celular", { width: 390, height: 700 }]]) {
      const ctx = await browser.newContext({ viewport }); const page = await ctx.newPage();
      await page.setContent(`<!doctype html><meta charset="utf-8"><body style="font-family:Arial,sans-serif;margin:16px"><p style="color:#666;font-size:13px">Para: ${m.to}<br>Assunto: <b>${m.subject}</b></p><hr>${m.html}</body>`);
      await page.screenshot({ path: `${out}/${name}-${label}.png`, fullPage: true });
      await ctx.close();
    }
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
