import { expect, test } from "@playwright/test";

/**
 * "Tire sua dúvida sobre este produto" (PR 1 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.1): o botão da
 * página do produto leva à conversa particular JÁ LIGADA ao produto; sem conta, o login avisa por quê e volta para a dúvida.
 * O serviço (produto publicado, CHECK, idempotência, IDOR, aviso ao dono) é coberto em tests/db/support-product.test.ts.
 */
const PRODUCT = "/p/pixel-led-p3-9-outdoor";
const ASK = "/minha-conta/suporte/novo?produto=pixel-led-p3-9-outdoor";

for (const vp of [{ name: "computador", width: 1280, height: 900 }, { name: "celular", width: 390, height: 844 }]) {
  test(`visitante (${vp.name}): o botão leva ao login com o contexto da dúvida e a volta para a conversa do produto`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(PRODUCT); await page.waitForLoadState("networkidle");
    const buttons = page.getByRole("link", { name: "Tire sua dúvida sobre este produto" });
    await expect(buttons).toHaveCount(2);                                                     // perto da compra e no quadro de ajuda
    for (const href of await buttons.evaluateAll((els) => els.map((e) => e.getAttribute("href")))) expect(href).toBe(ASK);
    await expect(page.getByRole("link", { name: /^Pedir ajuda$/ })).toHaveCount(0);           // D-2: um caminho só no quadro de ajuda
    await buttons.first().click();
    await page.waitForURL(/\/entrar\?voltar=/);
    expect(new URL(page.url()).searchParams.get("voltar")).toBe(ASK);
    await expect(page.getByRole("heading", { level: 1, name: "Entre para tirar sua dúvida" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("slug fora do padrão ou produto fora da loja: a tela comum de nova conversa (nada quebra, nada vaza)", async ({ page }) => {
  await page.goto("/minha-conta/suporte/novo?produto=..%2Fadmin");
  await page.waitForURL(/\/entrar\?voltar=/);
  expect(new URL(page.url()).searchParams.get("voltar")).toBe("/minha-conta/suporte/novo");   // o destino suspeito não é levado adiante
});
