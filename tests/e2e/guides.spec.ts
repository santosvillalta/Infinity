import { expect, test } from "@playwright/test";

// Guias para o Google (PR A): as migrations deixam os 3 guias como RASCUNHO; sem nada publicado a loja não mostra nada.
test("guias sem nada publicado: /guias e o endereço de um rascunho dão 404 e o rodapé não tem o link", async ({ page, request }) => {
  expect((await request.get("/manutencao")).status()).toBe(200);
  for (const url of ["/guias", "/guias/faixa-apagada-painel-de-led"]) expect((await request.get(url)).status(), url).toBe(404);
  await page.goto("/manutencao");
  await expect(page.locator("footer.st-footer")).toBeVisible();
  await expect(page.locator('a[href^="/guias"]')).toHaveCount(0);
});
