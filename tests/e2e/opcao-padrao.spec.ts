import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * Ordem das opções de venda pelas setas (pedido do dono, 10/11/2026 — docs/03-funcionalidades/OPCAO_PADRAO_PAINEL.md): a primeira à venda
 * com preço é a que a página do produto abre. Volta à ordem do seed no fim (banco compartilhado).
 */
const PRODUTO = "/p/pixel-led-p3-9-outdoor";

async function abaVenda(page: Page) {
  await page.goto("/admin/produtos?q=PIX-P39-OUT");
  await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/ }).first().click();
  await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Venda" }).click();
}

async function seta(page: Page, nome: string) {
  await abaVenda(page);
  await page.getByRole("button", { name: nome }).click();
  await expect(page.getByText(/na lista\. A loja mostra as opções nesta ordem/)).toBeVisible();
}

test("setas: a opção de cima é a que a página do produto abre", async ({ page }) => {
  await staffLogin(page, E2E_STAFF.admin);
  await page.goto(PRODUTO);
  await expect(page.getByRole("radio", { name: /^100 unidades/ })).toBeChecked();
  try {
    await seta(page, "Descer “100 unidades”");                         // 500, 100, 1.000
    await expect(page.getByRole("button", { name: "Subir “500 unidades”" })).toBeDisabled();   // já é a de cima
    await page.goto(PRODUTO);
    await expect(page.getByRole("radio", { name: /^500 unidades/ })).toBeChecked();
  } finally {
    // r223 B-4: volta à ordem do seed SÓ se a 1ª seta chegou a mexer — se ela falhou antes, o botão está desligado e clicar
    // esconderia o erro original atrás de um tempo esgotado
    await abaVenda(page).catch(() => undefined);
    const subir = page.getByRole("button", { name: "Subir “100 unidades”" });
    if (await subir.isEnabled().catch(() => false)) { await subir.click(); await page.waitForURL(/msg=/).catch(() => undefined); }
  }
  await page.goto(PRODUTO);
  await expect(page.getByRole("radio", { name: /^100 unidades/ })).toBeChecked();
});
