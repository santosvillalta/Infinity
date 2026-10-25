import { expect, test } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * Bug relatado pelo dono (servidor, 25/10): em Loja e empresa → Políticas, o texto digitado (sem salvar) na caixa de uma política
 * CONTINUAVA na caixa ao clicar em outra — risco de publicar o texto de uma política na outra. A troca é navegação do lado do
 * navegador (mesma página, outro `?p=`): a caixa precisa mostrar o texto DAQUELA política, e o rascunho da anterior não vaza.
 */
test("trocar de política mostra o texto dela; o rascunho da anterior não vaza", async ({ page }) => {
  await staffLogin(page, E2E_STAFF.admin);
  await page.goto("/admin/politicas?p=policies.returns_html"); await page.waitForLoadState("networkidle");
  const caixa = page.getByLabel(/^Texto de /);
  await expect(caixa).toHaveAccessibleName("Texto de Trocas e devoluções");
  await caixa.fill("RASCUNHO-DE-TROCAS-NAO-SALVO");
  await page.getByRole("link", { name: /Política de privacidade/ }).click();
  await expect(page).toHaveURL(/p=policies\.privacy_html/);
  await expect(caixa).toHaveAccessibleName("Texto de Política de privacidade (LGPD)");
  await expect(caixa).not.toHaveValue(/RASCUNHO-DE-TROCAS/);
  // volta: o rascunho também não reaparece (nada foi salvo)
  await page.getByRole("link", { name: /Trocas e devoluções/ }).click();
  await expect(caixa).toHaveAccessibleName("Texto de Trocas e devoluções");
  await expect(caixa).not.toHaveValue(/RASCUNHO-DE-TROCAS/);
});
