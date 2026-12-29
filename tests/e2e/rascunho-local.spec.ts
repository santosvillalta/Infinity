import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-234 parte B (docs/03-funcionalidades/RASCUNHO_LOCAL.md): o texto longo digitado no painel fica guardado NESTE navegador por 12 horas, é oferecido (nunca
 * restaurado sozinho) quando a tela volta, some ao salvar / sair / vencer, e não leva nada sensível. Computador e celular.
 */
const LONGO = "Módulo LED P3.9 para uso externo, com proteção contra chuva, cabo de dados e parafusos de fixação. Texto de teste do rascunho local.";
const CHAVE = "infinity:rascunho:v1:";

const guardados = (page: Page) => page.evaluate((p) => Object.entries(localStorage).filter(([k]) => k.startsWith(p)), CHAVE);

async function abrirProduto(page: Page) {
  await page.goto("/admin/produtos?q=PIX-P39-OUT");
  await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/ }).first().click();
  await expect(page.locator('textarea[name="descriptionHtml"]')).toBeAttached({ timeout: 90_000 });
  await page.locator("details", { has: page.locator('textarea[name="descriptionHtml"]') }).evaluate((d) => d.setAttribute("open", ""));
}
const descricao = (page: Page) => page.locator('textarea[name="descriptionHtml"]');

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(nome, () => {
    test.use({ viewport });

    test("produto: guarda a cada pausa, oferece ao voltar (sem restaurar sozinho), restaura pelo botão e descarta", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProduto(page);
      const antigo = await descricao(page).inputValue();
      await descricao(page).fill(LONGO);
      await expect.poll(async () => (await guardados(page)).length, { timeout: 10_000 }).toBe(1);   // grava depois de ~1 s parado
      const [, bruto] = (await guardados(page))[0];
      expect(JSON.parse(bruto).fields.descriptionHtml).toBe(LONGO);

      await page.reload();
      await expect(descricao(page)).toBeAttached({ timeout: 90_000 });
      const faixa = page.getByText(/Recuperamos o que você digitava às \d{2}:\d{2}\./);
      await expect(faixa).toBeVisible({ timeout: 30_000 });
      await expect(descricao(page)).toHaveValue(antigo);                                             // NÃO restaurou sozinho
      await page.getByRole("button", { name: "Restaurar meu texto" }).click();
      await page.locator("details", { has: descricao(page) }).evaluate((d) => d.setAttribute("open", ""));
      await expect(descricao(page)).toHaveValue(LONGO);
      await expect(faixa).toHaveCount(0);
      expect((await guardados(page)).length).toBe(1);                                                // continua guardado até salvar

      await page.reload();
      await expect(faixa).toBeVisible({ timeout: 90_000 });
      await page.getByRole("button", { name: "Descartar" }).click();
      await expect(faixa).toHaveCount(0);
      expect((await guardados(page)).length).toBe(0);
      await page.reload();
      await expect(descricao(page)).toBeAttached({ timeout: 90_000 });
      await expect(page.getByText(/Recuperamos o que você digitava/)).toHaveCount(0);
    });

    test("vence em 12 horas: depois disso não é oferecido e é apagado", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProduto(page);
      await descricao(page).fill(LONGO);
      await expect.poll(async () => (await guardados(page)).length, { timeout: 10_000 }).toBe(1);
      await page.evaluate((p) => { for (const [k, v] of Object.entries(localStorage)) if (k.startsWith(p)) { const e = JSON.parse(v); e.savedAt -= 13 * 3600_000; localStorage.setItem(k, JSON.stringify(e)); } }, CHAVE);
      await page.reload();
      await expect(descricao(page)).toBeAttached({ timeout: 90_000 });
      await expect(page.getByText(/Recuperamos o que você digitava/)).toHaveCount(0);
      expect((await guardados(page)).length).toBe(0);
    });

    test("rascunho de outra pessoa no mesmo computador nunca aparece", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProduto(page);
      const url = new URL(page.url());
      await page.evaluate(([p, path, texto]) => localStorage.setItem(`${p}outra-pessoa-0000:${path}#produto`, JSON.stringify({ v: 1, savedAt: Date.now(), fields: { descriptionHtml: texto } })), [CHAVE, url.pathname, LONGO]);
      await page.reload();
      await expect(descricao(page)).toBeAttached({ timeout: 90_000 });
      await expect(page.getByText(/Recuperamos o que você digitava/)).toHaveCount(0);
      await expect(descricao(page)).not.toHaveValue(LONGO);
    });

    test("política: guarda só a caixa de texto; o código do aplicativo digitado junto NUNCA vai ao navegador", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/politicas");
      const texto = page.locator("#texto-politica");
      await expect(texto).toBeVisible({ timeout: 90_000 });
      await texto.fill(LONGO);
      const codigo = page.locator('input[name="stepUpCode"]');
      if (await codigo.count()) await codigo.first().fill("654321");
      await expect.poll(async () => (await guardados(page)).length, { timeout: 10_000 }).toBe(1);
      const todo = JSON.stringify(await guardados(page));
      expect(todo).toContain("Módulo LED P3.9");
      expect(todo).not.toContain("654321");
      expect(todo).not.toMatch(/stepUp|senha|password/i);
    });

    test("sem internet: aviso, Salvar desligado e o texto guardado; volta a internet e o aviso some", async ({ page, context }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProduto(page);
      await descricao(page).fill(LONGO);
      await expect.poll(async () => (await guardados(page)).length, { timeout: 10_000 }).toBe(1);
      const salvar = page.getByRole("button", { name: /^Salvar/ }).first();
      await expect(salvar).toBeEnabled();
      await context.setOffline(true);
      await expect(page.getByText("Sem internet.")).toBeVisible();
      await expect(page.getByText(/Não clique em Salvar agora: o que você digitou está guardado neste computador/)).toBeVisible();
      await expect(salvar).toBeDisabled();
      await context.setOffline(false);
      await expect(page.getByText("Sem internet.")).toHaveCount(0);
      await expect(salvar).toBeEnabled();
    });

    test("envio que não chega ao servidor não vira tela de erro: a mensagem fica na tela, o texto fica e a volta oferece o rascunho com \"não deu certo\"", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProduto(page);
      await descricao(page).fill(LONGO);
      await expect.poll(async () => (await guardados(page)).length, { timeout: 10_000 }).toBe(1);
      await page.route("**/admin/produtos/**", (r) => (r.request().method() === "POST" ? r.abort("connectionreset") : r.continue()));
      await page.getByRole("button", { name: /^Salvar/ }).first().click();
      await expect(page.getByText(/Não deu para enviar\. O que você digitou continua aqui/)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("erro-painel")).toHaveCount(0);                                  // não caiu na página de erro
      await expect(descricao(page)).toHaveValue(LONGO);
      await page.unroute("**/admin/produtos/**");
      await page.reload();
      await expect(page.getByText(/A última vez que você tentou salvar foi às \d{2}:\d{2} e não deu certo\./)).toBeVisible({ timeout: 90_000 });
    });

    test("sair apaga todos os rascunhos do navegador", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProduto(page);
      await descricao(page).fill(LONGO);
      await expect.poll(async () => (await guardados(page)).length, { timeout: 10_000 }).toBe(1);
      await page.evaluate((p) => localStorage.setItem(`${p}outra-pessoa-0000:/admin/x#y`, JSON.stringify({ v: 1, savedAt: Date.now(), fields: { a: "x" } })), CHAVE);
      await page.evaluate(() => localStorage.setItem("outra-coisa", "fica"));
      const sair = page.getByRole("button", { name: "Sair" }).first();
      if (!(await sair.isVisible())) await page.getByRole("button", { name: /menu/i }).first().click();
      await page.locator("form[data-sign-out] button").filter({ visible: true }).first().click();
      await page.waitForURL(/\/admin\/login/, { timeout: 60_000 });
      expect((await guardados(page)).length).toBe(0);
      expect(await page.evaluate(() => localStorage.getItem("outra-coisa"))).toBe("fica");
    });
  });
}
