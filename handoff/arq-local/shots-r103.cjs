// Capturas do R-103 — servidor local de TESTE (porta 3241, fixtures do E2E). Pedido feito SEM conta pela tela; a fixture o deixa
// pago e ENVIADO (a caminho). Página do pedido: "Desistir da compra", formulário, confirmação. Painel: selo e nota da equipe.
// Uso: node shots-r103.cjs <pasta-de-saída> <raiz-do-repositório>   (NODE_PATH = node_modules do repositório)
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { chromium, devices } = require("@playwright/test");
const [out, repo] = process.argv.slice(2);
const BASE = "http://localhost:3241";
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const accounts = fs.readFileSync(`${repo}/scripts/e2e/accounts.ts`, "utf8");
const adminPass = /admin:\s*\{\s*email:\s*"admin@infinity\.local",\s*password:\s*"([^"]+)"/.exec(accounts)[1];
const at = async (page, sel, offset = 110) => {
  await page.evaluate(([s, o]) => { const a = document.querySelector(s); if (a) window.scrollTo(0, a.getBoundingClientRect().top + window.scrollY - o); }, [sel, offset]);
  await page.waitForTimeout(350);
};

async function guest(page, dev) {
  await page.goto(`${BASE}${PIXEL}`); await page.waitForLoadState("networkidle");
  await page.getByRole("radio", { name: /^500 unidades/ }).check();
  await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/checkout`); await page.waitForLoadState("networkidle");
  await page.getByLabel("Nome completo").fill("Quem Comprou"); await page.getByLabel("E-mail").fill(`captura.r103.${dev}@exemplo.com`);
  await page.getByLabel("Telefone / WhatsApp").fill("11933334444");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("CEP").fill("04567000");
  await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).waitFor();
  await page.getByLabel("Rua / avenida").fill("Rua do Comprador"); await page.getByLabel("Número").fill("77");
  await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
  await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await page.getByRole("button", { name: "Finalizar pedido" }).waitFor({ state: "visible" });
  await Promise.all([page.waitForURL(/\/pedido\//, { timeout: 30000 }), page.getByRole("button", { name: "Finalizar pedido" }).click()]);
  const orderId = /\/pedido\/([0-9a-f-]{36})/.exec(page.url())[1];
  execFileSync(process.execPath, [`${repo}/node_modules/tsx/dist/cli.mjs`, "--tsconfig", `${repo}/tsconfig.json`, `${__dirname}/cap-r103-fixture.ts`, orderId],
    { cwd: repo, env: { ...process.env, DATABASE_URL: "postgresql://infinity:infinity@localhost:5442/infinity_store_test", APP_ENV: "e2e" }, stdio: "pipe" });
  await page.reload(); await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(350);
  await page.screenshot({ path: `${out}/${dev}-0-pedido-enviado-topo.png` });
  await at(page, "[data-testid=pos-venda-pedido]");
  await page.screenshot({ path: `${out}/${dev}-1-pedido-a-caminho-botao.png` });
  await page.getByRole("button", { name: "Desistir da compra" }).click();
  await page.getByRole("radio", { name: "Desistência" }).check();
  await at(page, "[data-testid=pos-venda-pedido]");
  await page.screenshot({ path: `${out}/${dev}-2-formulario-desistir.png` });
  // ajuste do dono (a): "Como fazer a devolução" abre a janela com o passo a passo (toque/clique, sem hover)
  await page.getByRole("button", { name: "Como fazer a devolução" }).click();
  const dlg = page.getByRole("dialog", { name: "Como fazer a devolução" }); await dlg.waitFor(); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${dev}-2b-como-fazer-a-devolucao.png` });
  console.log(`${dev}: janela → ${(await dlg.innerText()).replace(/\s+/g, " ")}`);
  await page.keyboard.press("Escape"); await dlg.waitFor({ state: "hidden" });
  console.log(`${dev}: Esc fecha; foco volta para → ${await page.evaluate(() => document.activeElement?.textContent)}`);
  await page.getByRole("button", { name: "Enviar solicitação" }).click();
  await page.getByRole("status").filter({ hasText: /Registramos sua desistência/ }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await at(page, "[data-testid=pos-venda-pedido]");
  await page.screenshot({ path: `${out}/${dev}-3-confirmacao.png` });
  // o cartão da solicitação ativa também oferece "Como fazer a devolução"
  const card = page.locator("[data-testid=pos-venda-pedido] li").filter({ hasText: "Desistência" }).first();
  await card.getByRole("button", { name: "Como fazer a devolução" }).click();
  await page.getByRole("dialog", { name: "Como fazer a devolução" }).waitFor(); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${dev}-3b-cartao-como-fazer.png` });
  await page.getByRole("button", { name: "Fechar" }).click();
  console.log(`${dev}: ${(await page.getByRole("status").filter({ hasText: /Registramos/ }).innerText()).replace(/\s+/g, " ")}`);
}

async function admin(page, dev) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', "admin@infinity.local"); await page.fill('input[type="password"]', adminPass);
  await Promise.all([page.waitForURL(/\/admin(\/)?$/), page.press('input[type="password"]', "Enter")]);
  await page.goto(`${BASE}/admin/pos-venda`); await page.waitForLoadState("networkidle");
  const row = page.locator("tr, li, article").filter({ hasText: "Pedida antes da entrega" }).first();
  await row.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${dev}-4-painel-lista.png` });
  await Promise.all([page.waitForURL(/pos-venda\/[0-9a-f-]{36}/), row.getByRole("link").first().click()]); await page.waitForTimeout(500);
  await at(page, "[data-testid=desistencia-a-caminho]", 200);
  await page.screenshot({ path: `${out}/${dev}-5-painel-detalhe.png` });
  console.log(`${dev}: painel → ${await page.getByTestId("desistencia-a-caminho").innerText()}`);
  console.log(`${dev}: selo → ${await page.getByText(/^Arrependimento \(7 dias\)/).first().innerText()}`);
  console.log(`${dev}: aviso → ${await page.getByText(/^Devolução por arrependimento:/).first().innerText()}`);
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const [opts, dev] of [[{ viewport: { width: 1366, height: 900 } }, "computador"], [{ ...devices["Pixel 5"] }, "celular"]]) {
    const browser = await chromium.launch();
    await guest(await (await browser.newContext(opts)).newPage(), dev);
    await admin(await (await browser.newContext(opts)).newPage(), dev);
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
