import { expect, test, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * Painel › Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md): o dono cria o cupom pela tela (com o código do aplicativo), o cliente
 * com conta aplica no carrinho, o dono pausa e o código passa a ser recusado; reativar pede o código de novo. Dados: prepare-db +
 * prepare-preview + prepare-accounts (pixel com estoque; Bruno com senha). Tudo no banco de teste.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const CODE = `E2E-${Date.now().toString(36).toUpperCase()}`;          // único por execução (o banco do E2E é o mesmo nas repetições)
const CLIENTE = "bruno.teste@exemplo.com";

async function open(page: Page, href: string) { await page.goto(href); await page.waitForLoadState("networkidle"); }
async function customerLogin(page: Page) {
  await open(page, "/entrar");
  await page.getByLabel("E-mail").fill(CLIENTE);
  await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[CLIENTE]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/entrar"));
}
async function applyCoupon(page: Page, code: string) {
  await open(page, "/carrinho");
  const remover = page.getByRole("button", { name: /Remover cupom/ });
  if (await remover.count()) { await remover.click(); await page.waitForLoadState("networkidle"); }
  // com a mensagem da tentativa anterior, a caixa já vem aberta (clicar de novo a fecharia)
  if (!(await page.getByLabel("Código do cupom").isVisible())) await page.getByText("Tenho um cupom de desconto").click();
  await page.getByLabel("Código do cupom").fill(code.toLowerCase());
  await page.getByRole("button", { name: "Aplicar" }).click();
}

test.describe("Painel › Cupons", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("criar (recusa 60%) → cliente aplica → pausar → recusado → reativar com o código", async ({ page, browser }) => {
    test.setTimeout(240_000);
    await staffLogin(page, E2E_STAFF.admin);
    await open(page, "/admin/cupons");
    await expect(page.getByRole("heading", { name: "Cupons", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Novo cupom" }).first().click();
    await page.waitForURL(/\/admin\/cupons\/novo$/);
    const form = page.locator("#coupon-new");
    await form.getByLabel("Código do cupom").fill(CODE);
    await form.getByLabel("Desconto (%)").fill("60");
    await form.getByLabel("Usos por cliente").fill("1");
    await form.getByLabel("Termina em").fill("2027-02-28T23:59");
    await fillStepUp(page);
    await form.getByRole("button", { name: "Criar cupom" }).click();
    await expect(form.getByText("A porcentagem vai de 1% a 50%.")).toBeVisible();          // teto no servidor
    await form.getByLabel("Desconto (%)").fill("10");
    await fillStepUp(page);
    await form.getByRole("button", { name: "Criar cupom" }).click();
    await page.waitForURL(/\/admin\/cupons\/[0-9a-f-]{36}/);
    const detail = page.url().split("?")[0];
    await expect(page.getByRole("heading", { name: CODE })).toBeVisible();
    await expect(page.getByText("Ativo", { exact: true }).first()).toBeVisible();

    // cliente com conta aplica no carrinho
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const shop = await ctx.newPage();
    await customerLogin(shop);
    await open(shop, PIXEL);
    await shop.getByTestId("adicionar-carrinho").click();
    await expect(shop.getByText(/Adicionado ao carrinho/)).toBeVisible({ timeout: 30_000 });
    await applyCoupon(shop, CODE);
    await expect(shop.getByText(`Cupom ${CODE} aplicado`)).toBeVisible({ timeout: 30_000 });

    // o dono pausa: o código passa a ser recusado com a frase de sempre (R-149)
    await page.getByText("Pausar", { exact: true }).click();
    await page.getByLabel("Entendi o que vai mudar").check();
    await page.getByRole("button", { name: "Pausar cupom" }).click();
    await expect(page.getByText(/Cupom pausado/)).toBeVisible({ timeout: 30_000 });
    await applyCoupon(shop, CODE);
    await expect(shop.getByRole("alert").filter({ hasText: "Cupom inválido ou indisponível." })).toBeVisible();

    // reativar pede o código do aplicativo (se a confirmação recente venceu) e volta a valer
    await open(page, detail);
    await page.getByLabel("Entendi o que vai mudar").check();
    await fillStepUp(page);
    await page.getByRole("button", { name: "Reativar cupom" }).click();
    await expect(page.getByText(/Cupom reativado/)).toBeVisible({ timeout: 30_000 });
    await applyCoupon(shop, CODE);
    await expect(shop.getByText(`Cupom ${CODE} aplicado`)).toBeVisible({ timeout: 30_000 });
    await ctx.close();
  });

  test("quem não é Administrador não abre a tela de Cupons (Estoque)", async ({ page }) => {
    await staffLogin(page, E2E_STAFF.estoque);
    for (const rota of ["/admin/cupons", "/admin/cupons/novo"]) {               // r221 (B-4): o middleware barra e avisa
      await page.goto(rota);
      await expect(page).toHaveURL(/\/admin\?sem-permissao=1$/);
    }
    await expect(page.locator('a[href="/admin/cupons"]')).toHaveCount(0);
    await page.goto("/admin/promocoes");                                     // a tela de Promoções que ele abre não leva a Cupons
    await expect(page.getByRole("heading", { level: 1, name: "Central de promoções" })).toBeVisible();
    await expect(page.locator('a[href="/admin/cupons"]')).toHaveCount(0);
    await expect(page.getByText(/Novo cupom/)).toHaveCount(0);
  });
});
