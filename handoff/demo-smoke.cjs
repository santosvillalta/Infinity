const { chromium } = require("/home/user/Infinity/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const page = await browser.newPage({ baseURL: "http://localhost:3000", locale: "pt-BR" });
  const out = [];
  // painel
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill("admin@infinity.local");
  await page.getByLabel(/senha/i).fill("dev-only-change-me");
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/admin(\/|$)/, { timeout: 20000 });
  out.push("painel: " + (await page.getByRole("heading", { level: 1 }).first().textContent()));
  // loja: produto publicado → carrinho → checkout → pedido
  const p = await browser.newPage({ baseURL: "http://localhost:3000", locale: "pt-BR" });
  await p.goto("/p/pixel-led-p3-9-outdoor"); await p.waitForLoadState("networkidle");
  await p.getByRole("radio", { name: /^100 unidades/ }).check().catch(() => {});
  await p.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await p.getByText(/Adicionado ao carrinho/).waitFor({ timeout: 10000 });
  await p.goto("/checkout");
  await p.getByLabel("Nome completo").fill("Cliente Demo"); await p.getByLabel("E-mail").fill("demo@exemplo.com"); await p.getByLabel("Telefone / WhatsApp").fill("11999990000");
  await p.getByRole("button", { name: "Continuar" }).click();
  await p.getByLabel("CEP").fill("04567000");
  await p.getByLabel("Rua / avenida").fill("Rua de Teste"); await p.getByLabel("Número").fill("100");
  await p.getByLabel("Bairro").fill("Centro"); await p.getByLabel("Cidade").fill("São Paulo"); await p.getByLabel("Estado (UF)").fill("SP");
  await p.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
  await p.getByRole("button", { name: "Continuar" }).click();
  await p.getByRole("button", { name: "Revisar pedido" }).click();
  await p.getByRole("button", { name: "Finalizar pedido" }).click();
  await p.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 30000 });
  out.push("pedido: " + (await p.getByRole("heading", { level: 1 }).textContent()));
  out.push("pagamento: " + ((await p.locator("body").innerText()).match(/(Pagar com Mercado Pago|indisponível[^\n]*|ainda não está ativo[^\n]*|combinado[^\n]*)/i)?.[0] ?? "?"));
  console.log(out.join("\n"));
  await browser.close();
})().catch((e) => { console.error("FALHOU:", e.message); process.exit(1); });
