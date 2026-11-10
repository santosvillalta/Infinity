import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * Opção padrão escolhida no painel (pedido do dono, 10/11/2026 — docs/03-funcionalidades/OPCAO_PADRAO_PAINEL.md): o botão
 * "Tornar padrão" da aba Venda faz a página do produto abrir na opção escolhida. Volta ao padrão do seed no fim (banco compartilhado).
 */
const PRODUTO = "/p/pixel-led-p3-9-outdoor";

async function tornarPadrao(page: Page, label: string) {
  await page.goto("/admin/produtos?q=PIX-P39-OUT");
  await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/ }).first().click();
  await page.getByRole("navigation", { name: "Seções do produto" }).getByRole("link", { name: "Venda" }).click();
  await page.getByRole("button", { name: `Tornar “${label}” a opção padrão` }).click();
  await expect(page.getByText(`“${label}” agora é a opção padrão`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Tornar “${label}” a opção padrão` })).toHaveCount(0);   // a padrão não tem o botão
}

test("opção padrão: o painel escolhe e a página do produto abre nela", async ({ page }) => {
  await staffLogin(page, E2E_STAFF.admin);
  try {
    await tornarPadrao(page, "1.000 unidades");
    await page.goto(PRODUTO);
    await expect(page.getByRole("radio", { name: /1\.000 unidades/ })).toBeChecked();
  } finally {
    await tornarPadrao(page, "100 unidades");
  }
  await page.goto(PRODUTO);
  await expect(page.getByRole("radio", { name: /^100 unidades/ })).toBeChecked();
});
