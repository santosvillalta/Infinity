// Capturas do R-101 — textos do PAINEL. Servidor local de TESTE da suíte checkout-pro (3241, Checkout Pro ligado, gateway de teste).
// A: pedido PAGO com a sessão de prazo vencido (linha neutra). B: pedido CANCELADO com pagamento tardio (exceção, sem "Nenhuma ação").
// C: cobrança RETIDA por meio (saldo em conta). Uso: node shots-r101.cjs <saída> <repo> <dir-do-fixture>   (NODE_PATH = node_modules)
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { chromium } = require("@playwright/test");
const [out, repo, fixtureDir] = process.argv.slice(2);
const BASE = "http://localhost:3241";
const MP = "https://www.mercadopago.com.br";
const accounts = fs.readFileSync(`${repo}/scripts/e2e/accounts.ts`, "utf8");
const FABIO = "fabio.teste@exemplo.com";
const fabioPass = new RegExp(`"${FABIO.replace(/\./g, "\\.")}":\\s*"([^"]+)"`).exec(accounts)[1];
const adminPass = /admin:\s*\{\s*email:\s*"admin@infinity\.local",\s*password:\s*"([^"]+)"/.exec(accounts)[1];
const env = { ...process.env, DATABASE_URL: "postgresql://infinity:infinity@localhost:5442/infinity_store_test", APP_ENV: "e2e", CHECKOUT_PRO_GATEWAY_MODE: "fixture",
  FIXTURE_CHECKOUT_PRO_DIR: fixtureDir, CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: "100200300", PAYMENT_DIRECT_CHARGE_ENABLED: "false" };
const tsx = (script, ...args) => JSON.parse(execFileSync(process.execPath, [`${repo}/node_modules/tsx/dist/cli.mjs`, "--tsconfig", `${repo}/tsconfig.json`, script, ...args],
  { cwd: repo, env, encoding: "utf8" }).trim().split("\n").pop());
const fx = (...a) => tsx(`${repo}/scripts/e2e/prepare-checkout-pro.ts`, ...a);

async function customerOpensPayment(browser, orderId) {
  const ctx = await browser.newContext({ locale: "pt-BR" }); const page = await ctx.newPage();
  await ctx.route(`${MP}/**`, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>MP simulado</title><p>simulado</p>" }));
  await page.goto(`${BASE}/entrar`);
  await page.getByLabel("E-mail").fill(FABIO); await page.getByLabel("Senha", { exact: true }).fill(fabioPass);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
  await page.goto(`${BASE}/pedido/${orderId}`);
  await page.getByRole("button", { name: /Pagar R\$.*com Mercado Pago/ }).click();
  await page.waitForURL(/mercadopago\.com\.br/);
  await ctx.close();
}
async function adminPage(browser, viewport) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', "admin@infinity.local"); await page.fill('input[type="password"]', adminPass);
  await Promise.all([page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120000 }), page.press('input[type="password"]', "Enter")]);
  return { ctx, page };
}
const verify = async (page, orderId) => {
  await page.goto(`${BASE}/admin/pedidos/${orderId}`);
  await page.locator("[data-checkout-pro-admin]").getByRole("button", { name: "Verificar no Mercado Pago" }).first().click();
  await page.waitForLoadState("networkidle"); await page.waitForTimeout(800);
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const { ctx: actx, page: admin } = await adminPage(browser, { width: 1280, height: 900 });
  // A — pago, depois a sessão vence
  const A = fx("--order").orderId; await customerOpensPayment(browser, A);
  fx("--pay", A, "--status", "approved", "--method", "card"); await verify(admin, A);
  tsx(`${__dirname}/cap-r101-elapse.ts`, A);
  // B — sessão vence, a equipe cancela, o cliente paga depois pelo link antigo
  const B = fx("--order").orderId; await customerOpensPayment(browser, B);
  tsx(`${__dirname}/cap-r101-elapse.ts`, B);
  await admin.goto(`${BASE}/admin/pedidos/${B}`);
  await admin.getByLabel("Motivo do cancelamento").fill("prazo do link vencido (captura)");
  await admin.getByRole("button", { name: /Cancelar pedido/ }).click(); await admin.waitForLoadState("networkidle"); await admin.waitForTimeout(800);
  fx("--pay", B, "--status", "approved", "--method", "card"); tsx(`${__dirname}/cap-r101-discover.ts`, B);
  // C — cobrança retida por meio (saldo em conta)
  const C = fx("--order").orderId; await customerOpensPayment(browser, C);
  tsx(`${__dirname}/cap-r89-held.ts`, C);
  await actx.close();

  for (const [label, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]]) {
    const { ctx, page } = await adminPage(browser, viewport);
    for (const [name, id, sel] of [["pedido-pago-sessao-vencida", A, "[data-checkout-pro-admin]"], ["pedido-cancelado-pagamento-tardio", B, "[data-payment-exception]"], ["cobranca-retida", C, "[data-checkout-pro-admin]"]]) {
      await page.goto(`${BASE}/admin/pedidos/${id}`); await page.waitForLoadState("networkidle");
      const el = page.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/painel-${name}-${label}.png`, fullPage: label === "celular" });
      console.log(`${label} ${name}: ${(await el.innerText()).replace(/\s+/g, " ").slice(0, 400)}`);
      if (name === "pedido-cancelado-pagamento-tardio") console.log(`  "Nenhuma ação" visível: ${await page.getByText("Nenhuma ação de pagamento disponível").count()}`);
    }
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
