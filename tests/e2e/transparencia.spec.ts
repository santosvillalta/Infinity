import { expect, test } from "@playwright/test";

/** Transparência (Merchant reprovou por "Deturpação", 18/11/2026): produto sem compatibilidade cadastrada não mostra a seção "ainda não foi cadastrada";
 *  o logo do rodapé se chama como a loja; o telefone por extenso aparece (como `tel:`) quando o número está configurado no painel. */
for (const [nome, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
  test.describe(`transparência — ${nome}`, () => {
    test.use({ viewport });

    test("produto sem compatibilidade: sem a seção 'não cadastrada', sem atalho morto, só o convite curto", async ({ page }) => {
      await page.goto("/p/receiving-card-dh7508");
      await expect(page.getByRole("heading", { name: "Compatibilidade e aplicação" })).toHaveCount(0);
      await expect(page.getByText(/ainda não foi cadastrada/)).toHaveCount(0);
      await expect(page.locator('a[href="#compatibilidade"]')).toHaveCount(0);
      const convite = page.getByTestId("convite-compatibilidade");
      await expect(convite).toContainText("Não sabe se serve no seu painel?");
      await expect(convite.getByRole("link", { name: "Falar com a Infinity" })).toHaveAttribute("href", /\/(minha-conta\/suporte|institucional\/contato)/);
    });

    test("logo do rodapé usa o nome da loja, não 'Infinity Technology'", async ({ page }) => {
      await page.goto("/institucional/contato");
      const rotulos = await page.locator("footer svg[role=img]").evaluateAll((l) => l.map((s) => s.getAttribute("aria-label")));
      expect(rotulos.length).toBeGreaterThan(0);
      for (const r of rotulos) { expect(r).not.toBe("Infinity Technology"); expect(r).toBeTruthy(); }
    });

    test("telefone: quando configurado, aparece por extenso e como tel: no Contato e no rodapé (nada fixo no código)", async ({ page }) => {
      await page.goto("/institucional/contato");
      const tel = page.locator('a[href^="tel:+55"]');
      const n = await tel.count();
      test.skip(n === 0, "número da loja não configurado neste banco (o painel Empresa o define)");
      for (let i = 0; i < n; i++) {
        await expect(tel.nth(i)).toHaveText(/^\(\d{2}\) \d{4,5}-\d{4}$/);
        await expect(tel.nth(i)).toHaveAttribute("href", /^tel:\+55\d{10,11}$/);
      }
      await expect(page.locator("footer").locator('a[href^="tel:+55"]')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
}
