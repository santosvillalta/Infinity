import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md): erro de verdade ao montar a página (rotas de teste que só existem fora de produção).
 * Loja: cabeçalho continua, texto simples, nada técnico. Painel: menu continua, "Voltar para…", com a promessa de guardar textos longos por 12 horas (parte B).
 * Computador e celular.
 */
/** O que a pessoa vê nunca traz a mensagem. No servidor de DESENVOLVIMENTO o Next ainda põe a mensagem no código da página (`"stack":`); no build de produção a troca por um código — aí o teste confere que ela NÃO está no código. */
async function semMensagemNoCodigo(page: Page) {
  const html = await page.content();
  if (!/stack\\*"/.test(html)) expect(html).not.toContain("ERRO-DE-TESTE-SEGREDO");
}
const SEGREDO = /ERRO-DE-TESTE-SEGREDO|forcar-erro|Error:|at \w+ \(/;

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(nome, () => {
    test.use({ viewport });

    test("loja: erro numa página mostra a tela amigável, com o cabeçalho, sem texto técnico; Tentar de novo não derruba nada", async ({ page }) => {
      await page.goto("/dev/forcar-erro");
      const tela = page.getByTestId("erro-loja");
      await expect(tela).toBeVisible({ timeout: 90_000 });
      await expect(tela.getByRole("heading", { name: "Não conseguimos abrir esta página agora." })).toBeVisible();
      await expect(tela).toContainText("O problema é nosso, não seu.");
      await expect(tela).toContainText("o seu carrinho continua guardado neste aparelho");
      await expect(tela.getByRole("link", { name: "Voltar para o início" })).toHaveAttribute("href", "/");
      await expect(tela.getByRole("link", { name: /Ver todos os produtos/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /Infinity LED — início/ })).toBeVisible();   // o cabeçalho da loja continua
      expect(await page.locator("body").innerText()).not.toMatch(SEGREDO);
      await semMensagemNoCodigo(page);
      await tela.getByRole("button", { name: "Tentar de novo" }).click();
      await page.getByRole("button", { name: "Tentar de novo" }).dblclick();                   // clique duplo: só pede a página de novo
      await expect(page.getByTestId("erro-loja")).toBeVisible({ timeout: 60_000 });             // o problema continua: mostra de novo, sem laço
    });

    test("painel: erro numa tela mostra o aviso dentro do painel, com o menu, 'Voltar para…' e a promessa das 12 horas só para textos longos (parte B)", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/dev-forcar-erro");
      const tela = page.getByTestId("erro-painel");
      await expect(tela).toBeVisible({ timeout: 90_000 });
      await expect(tela.getByRole("heading", { name: "Não conseguimos carregar esta tela agora." })).toBeVisible();
      await expect(tela).toContainText("Pode ser a internet ou um problema nosso.");
      await expect(tela.getByRole("link", { name: "Voltar para a visão geral" })).toHaveAttribute("href", "/admin");
      await expect(page.getByRole("link", { name: "Produtos" }).first()).toBeAttached();       // o menu do painel continua
      const texto = await page.locator("body").innerText();
      expect(texto).not.toMatch(SEGREDO);
      expect(texto).toMatch(/texto longo[^.]*guardado neste computador por 12 horas/);
      await semMensagemNoCodigo(page);
      await tela.getByRole("button", { name: "Tentar de novo" }).click();
      await expect(page.getByTestId("erro-painel")).toBeVisible({ timeout: 60_000 });
    });

    test("painel sem internet: a frase muda para 'internet caiu' e lembra do texto longo guardado (parte B)", async ({ page, context }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/dev-forcar-erro");
      await expect(page.getByTestId("erro-painel")).toBeVisible({ timeout: 90_000 });
      await context.setOffline(true);
      await expect(page.getByTestId("erro-painel")).toContainText("Parece que a internet caiu", { timeout: 20_000 });
      expect(await page.locator("body").innerText()).toMatch(/guardado neste computador por 12 horas/);
      await context.setOffline(false);
      await expect(page.getByTestId("erro-painel")).toContainText("Pode ser a internet ou um problema nosso.", { timeout: 20_000 });
    });
  });
}
