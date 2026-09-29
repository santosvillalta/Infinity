import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";

/** E2E focado da 23D.3 — Centro de Atenção em desktop e celular. Dados: scripts/e2e/seed-attention.ts. */
const ADMIN = E2E_STAFF.admin;
async function login(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill(ADMIN.email);
  await page.getByLabel(/senha/i).fill(ADMIN.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 90_000 });
}
const semOverflow = async (page: Page, w: number, onde: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth), onde).toBeLessThanOrEqual(w + 1);

for (const [nome, viewport] of [["desktop", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test(`Centro de Atenção — ${nome}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    await login(page);

    // Visão Geral → "Precisa da sua atenção"
    const bloco = page.getByRole("heading", { name: "Precisa da sua atenção" });
    await expect(bloco).toBeVisible({ timeout: 90_000 });
    await semOverflow(page, viewport.width, "visão geral");
    await page.getByRole("link", { name: "Ver Centro de Atenção" }).click();
    await expect(page).toHaveURL(/\/admin\/atencao$/);
    await expect(page.getByRole("heading", { level: 1, name: "Centro de atenção" })).toBeVisible();
    await semOverflow(page, viewport.width, "centro de atenção");

    // filtros utilizáveis (selects nativos + botão, sem hover)
    const filtros = page.getByRole("form", { name: "Filtros do centro de atenção" });
    await filtros.getByLabel("Estado").selectOption("todos");
    await filtros.getByRole("button", { name: "Filtrar" }).click();
    await expect(page).toHaveURL(/estado=todos/);
    await expect(page.getByRole("article").first()).toBeVisible();

    // abrir detalhe: evidências, acompanhamento e histórico visíveis; ação de estado acessível sem hover
    await page.getByRole("link", { name: /^Abrir item/ }).first().click();
    await expect(page).toHaveURL(/\/admin\/atencao\/[0-9a-f]{16}/);
    for (const h of ["Evidências", "Acompanhamento", "Histórico"]) await expect(page.getByRole("heading", { name: h })).toBeVisible();
    await expect(page.getByText("Detectado", { exact: true })).toBeVisible();
    await semOverflow(page, viewport.width, "detalhe");
    // a ação disponível depende do estado atual (o outro viewport pode ter mudado o item antes)
    const HIST: Record<string, string> = { "Em análise": "Entrou em análise", Acompanhar: "Passou a ser acompanhado", Resolver: "Marcado como resolvido", Ignorar: "Ignorado", Reabrir: "Reaberto", "Manter ignorado": "Ignorado" };
    const acao = page.getByRole("button", { name: /^(Em análise|Acompanhar|Resolver|Ignorar|Reabrir|Manter ignorado)$/ }).first();
    await expect(acao).toBeVisible();                                          // visível sem hover
    const rotulo = (await acao.innerText()).trim();
    const eventosAntes = await page.getByText(HIST[rotulo], { exact: true }).count();
    await acao.click();
    await expect(page.getByRole("status").filter({ hasText: /Item |reconhecida/ })).toBeVisible();
    await expect(page.getByText(HIST[rotulo], { exact: true })).toHaveCount(eventosAntes + 1);
    await semOverflow(page, viewport.width, "detalhe após ação");
    await ctx.close();
  });
}
