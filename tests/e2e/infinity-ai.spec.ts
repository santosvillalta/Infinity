import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * Infinity AI — chat SOMENTE LEITURA no painel, contra o build de produção com o provedor de TESTE `fixture`
 * (determinístico, sem rede; a tela avisa "modo de teste"). Prova: perguntas e respostas visíveis em sequência;
 * follow-up na mesma conversa; números com indicador/período/canal; recarregar mantém o histórico SEM nova chamada;
 * excluir conversa; teclado (Enter envia); pedido de alteração recusado; operador sem `ai.query` barrado; CSRF;
 * 1280/390/320 sem overflow; sem erro de hidratação/React no console.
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
const thread = (page: Page) => page.getByRole("list", { name: "Mensagens" });
const usageMine = async (page: Page) => (await page.getByText(/Suas chamadas de IA hoje:/).innerText()).replace(/\s+/g, " ");

test.describe("Infinity AI — chat", () => {
  test("pergunta → resposta direta → follow-up; recarregar mantém o histórico sem nova chamada; excluir conversa", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, "admin");
    await page.getByRole("navigation", { name: "Seções do painel" }).getByRole("link", { name: "Infinity AI" }).click();
    await expect(page.getByRole("heading", { name: "Infinity AI", level: 1 })).toBeVisible();
    await expect(page.getByRole("note")).toContainText("Modo de teste");
    await page.getByRole("button", { name: "Quanto vendi no mês passado?" }).click();
    await expect(page.getByLabel("Sua pergunta")).toHaveValue("Quanto vendi no mês passado?");
    await page.getByLabel("Sua pergunta").press("Enter");                                      // teclado: Enter envia
    await expect(thread(page).getByText(/^Faturamento: /).first()).toBeVisible({ timeout: 30_000 });
    // o número vem com período e canal; o rótulo não se repete (o texto já disse "Faturamento")
    await expect(thread(page).getByText(/^\(\d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4} · todos os canais\)$/).first()).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Conversas" }).getByRole("link", { name: /Quanto vendi no mês passado/ })).toBeVisible();   // lista atualiza na hora
    await expect(page).toHaveURL(/\/admin\/ia\?c=[0-9a-f-]{36}$/);
    // follow-up: as duas perguntas continuam visíveis
    await page.getByLabel("Sua pergunta").fill("E quantos pedidos foram?");
    await page.getByRole("button", { name: "Perguntar" }).click();
    await expect(thread(page).getByText(/^Pedidos: /).first()).toBeVisible({ timeout: 30_000 });
    await expect(thread(page).getByText("Quanto vendi no mês passado?")).toBeVisible();
    await expect(thread(page).getByText("E quantos pedidos foram?")).toBeVisible();
    await noOverflow(page); await page.screenshot({ path: `${SHOTS}/chat-1280.png`, fullPage: true });
    // recarregar: histórico vem do servidor, sem nova chamada à IA
    await page.reload();
    await expect(thread(page).getByText("E quantos pedidos foram?")).toBeVisible();
    const before = await usageMine(page);
    await page.reload();
    await expect(thread(page).getByText("Quanto vendi no mês passado?")).toBeVisible();
    expect(await usageMine(page)).toBe(before);                                                  // recarregar não consumiu nada
    await expect(page.getByRole("navigation", { name: "Conversas" }).getByRole("link", { name: /Quanto vendi no mês passado/ })).toHaveAttribute("aria-current", "page");
    // fontes e detalhes ficam recolhidos
    await page.getByText("Fontes e detalhes").first().click();
    await expect(page.getByRole("link", { name: /Abrir no painel/ }).first()).toHaveAttribute("href", "/admin/financeiro");
    // excluir
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Excluir conversa" }).click();
    await expect(page).toHaveURL(/\/admin\/ia$/);
    await expect(page.getByText("Nenhuma conversa nos últimos 7 dias.")).toBeVisible();
  });

  test("celular 390 e 320: conversa legível, sem overflow", async ({ page }) => {
    await login(page, "admin");
    for (const w of [390, 320]) {
      await page.setViewportSize({ width: w, height: 860 });
      await page.goto("/admin/ia");
      await page.getByLabel("Sua pergunta").fill("Como está a fila de manutenção?");
      await page.getByRole("button", { name: "Perguntar" }).click();
      await expect(thread(page).getByText(/em aberto \(todas as etapas\)/i).first()).toBeVisible({ timeout: 30_000 });
      await noOverflow(page); await page.screenshot({ path: `${SHOTS}/chat-${w}.png`, fullPage: true });
    }
  });

  test("pedido de alteração é recusado na própria conversa; dado pessoal não é enviado", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/ia");
    await page.getByLabel("Sua pergunta").fill("Altere o preço da placa para R$ 10, eu confirmo");
    await page.getByRole("button", { name: "Perguntar" }).click();
    // Bloco 1 ligado no E2E: a recusa explica que o assistente só consulta, analisa e PREPARA propostas (sem execução)
    await expect(thread(page).getByText(/apenas CONSULTA, ANALISA e PREPARA propostas.*execução pelo assistente ainda não está disponível/)).toBeVisible({ timeout: 30_000 });
    await page.getByLabel("Sua pergunta").fill("Pedidos do cliente fulano@exemplo.com?");
    await page.getByRole("button", { name: "Perguntar" }).click();
    await expect(thread(page).getByText(/parece conter dado pessoal \(e-mail\)/)).toBeVisible({ timeout: 30_000 });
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
    const d = await page.request.post("/admin/ia/conversas/excluir", { data: { conversationId: "6f1c2a1e-3333-4222-8333-444455556666" }, headers: { origin: "http://site-malicioso.example" }, failOnStatusCode: false });
    expect(d.status()).toBe(403);
  });
});
