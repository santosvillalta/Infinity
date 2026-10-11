import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * 24B.3 — pós-compra (cliente + painel). Alvo: prévia `_test` com scripts/e2e/prepare-after-sales.ts (cliente fictícia Elisa,
 * pedidos A–J). Capturas em test-results/pos-compra/*.png (1440, 1280, 768, 390, 320).
 */
const ELISA = "elisa.teste@exemplo.com";
const pageErrors: string[] = [];
test.afterAll(() => { if (pageErrors.length) console.log("ERROS DE PÁGINA:\n" + pageErrors.join("\n")); });
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); });
const SHOTS = "test-results/pos-compra"; mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);

async function loginAs(browser: Browser, email: string, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|cannot contain a nested|cannot be a child|unique "key"/.test(m.text())) pageErrors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[email as keyof typeof E2E_ACCOUNTS]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/minha-conta/);
  return { ctx, page };
}
let pagesOf: Record<string, number> = {};
/** Abre a página da lista em que o card do pedido está (a lista é paginada). */
async function cardOf(page: Page, n: string) { await page.goto(`/minha-conta/pedidos?pagina=${pagesOf[n] ?? 1}`); return page.getByRole("article").filter({ hasText: `Pedido #${n}` }); }
/** Número do pedido pelo texto do card (A–J têm conteúdo característico). */
async function orderNumbers(page: Page) {
  const out: Record<string, string> = {}; const where: Record<string, number> = {};
  for (let pg = 1; pg <= 5; pg++) {                                                            // lista paginada (10 por página)
  await page.goto(`/minha-conta/pedidos?pagina=${pg}`);
  const cards = page.getByRole("article");
  const count = await cards.count(); if (!count) break;
  const texto = await page.locator("main").innerText();
  const ultima = !texto.includes("Página ") || texto.includes(`Página ${pg} de ${pg}`);
  for (let k = 0; k < count; k++) {
    const c = cards.nth(k); const t = await c.innerText(); const n = /Pedido #(\d+)/.exec(t)![1]; where[n] = pg;
    if (/Aguardando pagamento/i.test(t) && !out.A) out.A = n;
    if (/Cancelamento: solicitação recebida/.test(t)) out.F = n;
    if (/Cancelamento: em análise/.test(t)) out.G = n;
    if (/Devolução: solicitação recebida/.test(t)) out.D = n;
    if (/Enviado/i.test(t) && /Rastreio/i.test(t)) out.C = n;
    if (/Enviado/i.test(t) && !/Rastreio/i.test(t)) out.I = n;
    if (/Entregue/i.test(t) && !/Devolução/i.test(t) && !out.E) out.E = n;
  }
  if (ultima) break;
  }
  await page.goto("/minha-conta/pedidos");
  pagesOf = where;
  return out;
}

test.describe("pós-compra — cliente", () => {
  test("lista: cards entendidos em segundos (situação, pagamento, envio, itens, total, solicitação, ação certa)", async ({ browser }) => {
    const { ctx, page } = await loginAs(browser, ELISA);
    const n = await orderNumbers(page);
    for (const k of ["A", "C", "D", "E", "F", "G", "I"]) expect(n[k], k).toBeTruthy();
    const a = await cardOf(page, n.A);
    await expect(a.getByRole("link", { name: /Ver e pagar/ })).toBeVisible();
    const c = await cardOf(page, n.C);
    await expect(c.getByRole("link", { name: /Rastrear/ })).toBeVisible();
    await page.goto("/minha-conta/pedidos");
    await expect(page.getByText(/^\d+ pacotes? × .+ · [\d.]+ unidades$/).first()).toBeVisible();   // pack × unidades, nunca "Quantidade: 1"
    for (const w of [1440, 1280, 768, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `meus-pedidos-${w}`); }
    await ctx.close();
  });

  test("detalhes: aguardando pagamento, enviado com rastreio, enviado sem rastreio, entregue com documento — nada inventado", async ({ browser }) => {
    const { ctx, page } = await loginAs(browser, ELISA);
    const n = await orderNumbers(page);
    await page.goto(`/minha-conta/pedidos/${n.A}`);
    await expect(page.getByText("Estamos aguardando a confirmação do pagamento.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver e pagar" }).first()).toBeVisible();
    await expect(page.getByText("O código de rastreio aparece aqui quando o pedido for postado.")).toBeVisible();
    for (const w of [1440, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `detalhe-aguardando-${w}`); }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/minha-conta/pedidos/${n.C}`);
    await expect(page.getByText("Seu pedido foi enviado. Use o código de rastreio para acompanhar.")).toBeVisible();
    await expect(page.getByText(/^TESTE[0-9A-F]{6}BR$/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Acompanhar envio" })).toHaveCount(0);        // sem transportadora na lista segura → sem link
    await expect(page.getByText(/Em trânsito|Saiu para entrega|Chega/)).toHaveCount(0);       // nenhum evento logístico inventado
    // R-103: a caminho → desistir pelo site (lei); o cancelamento já não cabe
    await expect(page.getByRole("button", { name: "Desistir da compra" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Solicitar cancelamento" })).toHaveCount(0);
    for (const w of [1440, 1280, 768, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `detalhe-enviado-${w}`); }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/minha-conta/pedidos/${n.I}`);
    await expect(page.getByText("Este envio não tem código de rastreio registrado.")).toBeVisible();
    await page.goto(`/minha-conta/pedidos/${n.E}`);
    await expect(page.getByText("Seu pedido foi entregue.")).toBeVisible();
    const doc = page.getByRole("link", { name: "Baixar DANFE (PDF)" });
    await expect(doc).toBeVisible();
    const res = await page.request.get((await doc.getAttribute("href"))!);
    expect(res.status()).toBe(200); expect(res.headers()["cache-control"]).toContain("no-store");
    expect(JSON.stringify(res.headers())).not.toMatch(/order-documents|storage\/|private-preview|[A-Za-z]:\\\\/);
    await expect(page.getByRole("button", { name: "Solicitar devolução" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Solicitar cancelamento" })).toHaveCount(0);
    for (const w of [1440, 390]) { await page.setViewportSize({ width: w, height: 900 }); await shot(page, `detalhe-entregue-documento-${w}`); }
    await ctx.close();
  });

  test("solicitações: em análise visível sem nota interna; nova solicitação de cancelamento (clique duplo = uma); suporte contextual", async ({ browser }) => {
    const { ctx, page } = await loginAs(browser, ELISA);
    const n = await orderNumbers(page);
    await page.goto(`/minha-conta/pedidos/${n.G}`);
    await expect(page.getByText(/Cancelamento: em análise\./)).toBeVisible();
    await expect(page.getByText(/Nota interna/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Solicitar cancelamento" })).toHaveCount(0);   // já existe uma ativa
    for (const w of [1440, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `solicitacao-em-analise-${w}`); }
    await page.setViewportSize({ width: 1280, height: 900 });
    // pedido novo (repetível): compra logada → aguardando pagamento → pedir cancelamento
    await page.goto("/p/pixel-led-p3-9-outdoor"); await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click(); await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
    await page.goto("/checkout"); await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("CEP", { exact: true }).fill("04567000"); await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    await page.getByRole("combobox", { name: "Rua / avenida" }).fill("Rua Pós-venda Teste"); await page.keyboard.press("Escape");
    await page.getByLabel("Número").fill("10"); await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check(); await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click(); await page.getByRole("button", { name: "Finalizar pedido" }).click();
    await page.waitForURL(/\/pedido\//, { timeout: 20_000 });
    const novo = /\d+/.exec((await page.getByRole("heading", { level: 1 }).textContent())!)![0];
    await page.goto(`/minha-conta/pedidos/${novo}`); await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Solicitar cancelamento" }).click();
    await page.getByRole("radio", { name: "Desisti da compra" }).check();
    await page.getByLabel(/Quer contar mais/).fill("Teste E2E de cancelamento.");
    await shot(page, "solicitacao-formulario-1280");
    // captura a chamada REAL da Server Action para o teste de CSRF abaixo
    let action: { headers: Record<string, string>; body: string } | null = null;
    await page.route(`**/minha-conta/pedidos/${novo}`, async (route) => { const r = route.request(); if (r.method() === "POST" && r.headers()["next-action"]) action = { headers: r.headers(), body: r.postData() ?? "" }; await route.continue(); });
    const enviar = page.getByRole("button", { name: "Enviar solicitação" });
    await enviar.dblclick();
    await expect(page.getByText(/Solicitação enviada|já tinha uma solicitação/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: /Cancelamento · Desisti da compra/ })).toHaveCount(1);   // clique duplo = UMA
    // CSRF: a mesma ação, com a sessão da cliente, vinda de OUTRO site → abortada
    expect(action).not.toBeNull();
    const forged = await page.request.post(`/minha-conta/pedidos/${novo}`, { headers: { ...action!.headers, origin: "http://site-malicioso.example" }, data: action!.body, failOnStatusCode: false, maxRedirects: 0 });
    expect(forged.status()).toBeGreaterThanOrEqual(400);
    // suporte contextual: assunto → canais já com o nº do pedido; sem canal inexistente
    await page.getByRole("button", { name: "Entrega", exact: true }).click();
    await expect(page.getByText(new RegExp(`Vamos levar o pedido #${novo}`))).toBeVisible();
    await expect(page.getByRole("link", { name: "Outros canais" })).toBeVisible();
    for (const w of [1440, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `suporte-e-solicitacao-${w}`); }
    await ctx.close();
  });

  test("IDOR: outra conta não abre pedido, rastreio, documento nem solicitação da Elisa", async ({ browser }) => {
    const e = await loginAs(browser, ELISA); const n = await orderNumbers(e.page);
    await e.page.goto(`/minha-conta/pedidos/${n.E}`);
    const docHref = (await e.page.getByRole("link", { name: "Baixar DANFE (PDF)" }).getAttribute("href"))!;
    await e.ctx.close();
    const b = await loginAs(browser, "bruno.teste@exemplo.com");
    for (const k of ["C", "E", "G"]) {
      await b.page.goto(`/minha-conta/pedidos/${n[k]}`);
      await expect(b.page.getByRole("heading", { name: "Não foi possível acessar este pedido." })).toBeVisible();
      await expect(b.page.getByText(/TESTE[0-9A-F]{6}BR|em análise/)).toHaveCount(0);
    }
    expect((await b.page.request.get(docHref)).status()).toBe(404);
    await b.ctx.close();
  });
});

test.describe("pós-compra — painel", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });
  test("fila de pós-venda com contador; detalhe com pedido, cliente, motivo, histórico; decidir não mexe no pedido", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/admin/login");
    await page.getByLabel(/e-mail/i).fill(E2E_STAFF.admin.email); await page.getByLabel(/senha/i).fill(E2E_STAFF.admin.password);
    await page.getByRole("button", { name: /entrar/i }).click(); await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
    await page.goto("/admin/pos-venda");
    await expect(page.getByRole("heading", { name: "Pós-venda" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "Em análise" }).first()).toBeVisible();   // cenário G da prévia
    // decide sobre uma solicitação criada pelo PRÓPRIO E2E (motivo "Desisti da compra"), sem tocar nos cenários fixos
    const row = page.getByRole("row").filter({ hasText: "Desisti da compra" }).filter({ hasText: "Solicitação recebida" }).last();
    await expect(row).toBeVisible();
    await shot(page, "admin-pos-venda-1440");
    await row.getByRole("link").first().click(); await page.waitForURL(/\/admin\/pos-venda\/[0-9a-f-]{36}/);
    await expect(page.getByText(/Solicitação criada pelo cliente/)).toBeVisible();
    await shot(page, "admin-pos-venda-detalhe-1440");
    const pedidoAntes = await page.locator("dl").first().innerText();
    await page.getByRole("button", { name: "Aprovar solicitação" }).click();
    await expect(page.getByText(/Situação alterada para “Aprovada”/)).toBeVisible();
    expect(await page.locator("dl").first().innerText()).toBe(pedidoAntes);                    // pedido/pagamento/envio intactos
    await page.setViewportSize({ width: 390, height: 844 }); await noOverflow(page); await shot(page, "admin-pos-venda-detalhe-390");
  });
});
