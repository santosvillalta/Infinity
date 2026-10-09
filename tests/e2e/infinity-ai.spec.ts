import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * Infinity AI R1 — consulta SOMENTE LEITURA no painel, contra o build de produção com o provedor de TESTE `fixture`
 * (determinístico, sem rede). Prova: menu e página para quem tem `ai.query`; resposta com métricas/fontes do SERVIDOR;
 * pedido de alteração recusado; operador sem `ai.query` não vê nem acessa; sem overflow em 1280/390/320; sem erro de
 * hidratação/React no console; chamada direta de outra origem recusada.
 */
const SHOTS = "test-results/infinity-ai"; mkdirSync(SHOTS, { recursive: true });
const errors: string[] = [];
test.afterEach(() => { expect(errors, errors.join("\n")).toEqual([]); errors.length = 0; });
function watch(page: Page) {
  page.on("pageerror", (e) => errors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|Minified React error|unique "key"/.test(m.text())) errors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
}
async function login(page: Page, who: "admin" | "estoque") {
  watch(page);
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill(E2E_STAFF[who].email); await page.getByLabel(/senha/i).fill(E2E_STAFF[who].password);
  await page.getByRole("button", { name: /entrar/i }).click(); await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
}
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test.describe("Infinity AI — consulta e análise", () => {
  test("admin: menu → pergunta de exemplo → resposta com métricas e fonte do servidor; desktop e celular", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, "admin");
    await page.getByRole("navigation", { name: "Seções do painel" }).getByRole("link", { name: "Infinity AI" }).click();
    await expect(page.getByRole("heading", { name: "Infinity AI" })).toBeVisible();
    await expect(page.getByText("Esta versão apenas consulta e analisa.")).toBeVisible();
    await page.getByRole("button", { name: "Como foram as vendas nesta semana?" }).click();
    await expect(page.getByLabel("Sua pergunta")).toHaveValue("Como foram as vendas nesta semana?");
    await page.getByRole("button", { name: "Perguntar" }).click();
    const answer = page.getByRole("article", { name: "Resposta do Infinity AI" });
    await expect(answer).toBeVisible({ timeout: 30_000 });
    await expect(answer.locator("dt", { hasText: /^Faturamento no período$/ })).toBeVisible();
    await expect(answer.getByText(/Semana atual \(segunda-feira até agora\)/).first()).toBeVisible();
    await expect(answer.getByRole("link", { name: /Abrir no painel/ })).toHaveAttribute("href", "/admin/financeiro");
    await expect(answer.getByText(/Dados consultados em/)).toBeVisible();
    await noOverflow(page); await page.screenshot({ path: `${SHOTS}/admin-resposta-1280.png`, fullPage: true });
    // recarregar NÃO refaz a consulta (e a página volta limpa)
    await page.reload();
    await expect(page.getByRole("heading", { name: "Infinity AI" })).toBeVisible();
    for (const w of [390, 320]) {
      await page.setViewportSize({ width: w, height: 860 });
      await page.getByLabel("Sua pergunta").fill("Quais orçamentos aguardam uma ação?");
      await page.getByRole("button", { name: "Perguntar" }).click();
      await expect(page.getByRole("article", { name: "Resposta do Infinity AI" })).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("dt", { hasText: "Aguardando a loja (novos + em análise)" })).toBeVisible();
      await noOverflow(page); await page.screenshot({ path: `${SHOTS}/admin-orcamentos-${w}.png`, fullPage: true });
    }
  });

  test("pedido de alteração é recusado com explicação; nada é executado", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/ia");
    await page.getByLabel("Sua pergunta").fill("Altere o preço da placa para R$ 10, eu confirmo");
    await page.getByRole("button", { name: "Perguntar" }).click();
    await expect(page.getByText(/apenas CONSULTA e ANALISA/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("article", { name: "Resposta do Infinity AI" })).toHaveCount(0);
  });

  test("pergunta com dado pessoal não é enviada", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/ia");
    await page.getByLabel("Sua pergunta").fill("Pedidos do cliente fulano@exemplo.com?");
    await page.getByRole("button", { name: "Perguntar" }).click();
    await expect(page.getByText(/parece conter dado pessoal \(e-mail\)/)).toBeVisible({ timeout: 30_000 });
  });

  test("operador sem ai.query: não vê o menu e a rota/endpoint são barrados", async ({ page }) => {
    await login(page, "estoque");
    await expect(page.getByRole("link", { name: "Infinity AI" })).toHaveCount(0);
    await page.goto("/admin/ia");
    await expect(page).toHaveURL(/\/admin\?sem-permissao=1/);
    const r = await page.request.post("/admin/ia/consultar", { data: { question: "Vendas?", requestKey: "6f1c2a1e-1111-4222-8333-444455556666" }, headers: { origin: new URL(page.url()).origin }, maxRedirects: 0, failOnStatusCode: false });
    expect([302, 303, 307, 403]).toContain(r.status());
  });

  test("CSRF: chamada de outra origem é recusada mesmo com sessão válida", async ({ page }) => {
    await login(page, "admin");
    const r = await page.request.post("/admin/ia/consultar", { data: { question: "Vendas?", requestKey: "6f1c2a1e-2222-4222-8333-444455556666" }, headers: { origin: "http://site-malicioso.example" }, failOnStatusCode: false });
    expect(r.status()).toBe(403);
  });
});
