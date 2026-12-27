import { expect, test, type Page } from "@playwright/test";

/**
 * Arq 42 (19/11/2026, pedido do dono: "no celular a loja tem que abrir primeiro o catálogo de produtos"): a página inicial no celular
 * (< 768 px) põe busca, categorias e produtos logo no topo; computador (>= 1024 px) continua como era (menos o bloco da Retirada,
 * que desce para depois dos produtos). MESMO HTML nos dois: o que muda é só estilo/ordem — por isso as duas visões leem o mesmo DOM.
 * Independe do que há publicado: usa só o que existir (o banco de E2E tem ao menos um produto ativo).
 */
const H1 = "Peças, componentes e soluções para painéis de LED.";
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
/** topo (y) do último cartão VISÍVEL (os excedentes ficam no HTML, escondidos por estilo) */
/** y absoluto do topo de cada seção, na ordem em que aparecem: a ordem tem de ser Categorias → Produtos → Manutenção → Ajuda (a Retirada, quando ligada, entra entre Produtos e Manutenção; o E2E roda com ela desligada — a ordem dela é coberta por `home-ordem-secoes.test.ts`) */
const sectionTops = (page: Page) => page.evaluate(() => {
  const top = (sel: string) => { const e = document.querySelector(sel); if (!e) throw new Error(`seção ausente: ${sel}`); return e.getBoundingClientRect().top + scrollY; };
  return [top("#categorias"), top('section[aria-labelledby="produtos-titulo"]'), top("#manutencao"), top("#ajuda")];
});
const expectOrder = (tops: number[]) => { for (let i = 1; i < tops.length; i++) expect(tops[i], `seção ${i} deve vir depois da ${i - 1}`).toBeGreaterThan(tops[i - 1]); };
const visibleTiles = (page: Page) => page.locator("a.st-product").evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).length);

for (const width of [360, 390]) {
  test.describe(`home no celular (${width} px) — vitrine primeiro`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });

    test("o primeiro produto aparece na 1ª tela, com preço e botão visíveis sem hover; um só H1", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1, name: H1 })).toBeVisible();
      const first = page.locator("a.st-product").first();
      await expect(first).toBeVisible();
      const box = (await first.boundingBox())!;
      expect(box.y, "o 1º produto tem de começar dentro da 1ª tela (antes: 2.122 px)").toBeLessThan(560);
      const cta = first.getByTestId("tile-cta");
      await expect(cta).toBeVisible();
      expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(first).toContainText(/R\$|Sob consulta/);   // preço (ou "Sob consulta"): nunca um cartão sem informação de preço
      await noOverflow(page);
    });

    test("R-226: \"Comprar peças\" e \"Consertar painel\" sob a frase; ficha de manutenção em 2º; 2 primeiros produtos na 1ª tela", async ({ page }) => {
      await page.goto("/");
      const botoes = page.getByTestId("hero-celular").getByRole("link");
      await expect(botoes).toHaveText(["Comprar peças", "Consertar painel"]);
      for (const b of await botoes.all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(botoes.nth(0)).toHaveAttribute("href", "/c");
      await expect(botoes.nth(1)).toHaveAttribute("href", "/manutencao");
      const fichas = page.locator("#categorias").getByRole("link");
      await expect(fichas.nth(1)).toHaveText("Manutenção de painéis");
      const dois = await page.locator("a.st-product").evaluateAll((els) => els.slice(0, 2).map((e) => e.querySelector('[data-testid="tile-cta"]')!.getBoundingClientRect().bottom));
      for (const baixo of dois) expect(baixo, "preço e botão dos 2 primeiros produtos dentro da 1ª tela").toBeLessThanOrEqual(844);
      await noOverflow(page);
    });

    test("categorias viram fichas de 44 px que rolam de lado; botões grandes e atalhos de busca saem do celular", async ({ page }) => {
      await page.goto("/");
      const chips = page.locator("#categorias");
      const all = chips.getByRole("link", { name: "Todos os produtos", exact: true });
      await expect(all).toBeVisible();
      expect((await all.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      await expect(chips.getByRole("link", { name: "Manutenção de painéis" })).toHaveCount(1);
      // hero: sem os botões grandes e sem os atalhos de busca no celular (a vitrine está logo abaixo; a busca está no topo)
      const hero = page.locator("section").first();
      await expect(hero.getByRole("link", { name: "Ver produtos" })).toBeHidden();
      await expect(hero.getByRole("link", { name: "Pixel P3.9" })).toBeHidden();
      // mesmo HTML: o texto de apoio continua no DOM (só encurtado a 2 linhas por estilo)
      await expect(page.getByText(/Pixels, módulos, receiver cards, controladoras/)).toHaveCount(1);
    });

    test("ordem das seções: Categorias → Produtos → Manutenção → Ajuda; sem arte animada (canvas) no celular", async ({ page }) => {
      await page.goto("/");
      expectOrder(await sectionTops(page));
      await expect(page.locator("main canvas"), "mesmo HTML: a arte existe no DOM").toHaveCount(1);   // (mesmo HTML) ...
      await expect(page.locator("main canvas")).toBeHidden();                                                     // ... mas escondida por estilo
    });

    test("até 12 produtos no celular e o botão 'Ver todos os produtos' leva ao catálogo", async ({ page }) => {
      await page.goto("/");
      expect(await visibleTiles(page)).toBeLessThanOrEqual(12);
      await page.getByRole("link", { name: "Ver todos os produtos" }).last().click();
      await expect(page).toHaveURL(/\/c$/);
    });
  });
}

test.describe("home no computador (1440 px) — continua como era", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("hero completo, categorias em cartões, no máximo 8 produtos, sem botão no cartão (a faixa de hover continua)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const hero = page.locator("section").first();
    await expect(hero.getByRole("link", { name: "Ver produtos" })).toBeVisible();
    await expect(hero.getByRole("link", { name: "Pixel P3.9" })).toBeVisible();
    await expect(page.locator("#categorias").getByRole("link", { name: "Todos os produtos", exact: true })).toBeHidden();
    await expect(page.getByTestId("hero-celular")).toBeHidden();                              // R-226: botões só no celular
    await expect(page.locator("#categorias").getByRole("link", { name: "Manutenção de painéis" })).toBeHidden();
    expect(await visibleTiles(page)).toBeLessThanOrEqual(8);
    await expect(page.getByTestId("tile-cta").first()).toBeHidden();
    expectOrder(await sectionTops(page));
    await noOverflow(page);
  });
});
