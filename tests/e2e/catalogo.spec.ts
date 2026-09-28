import { expect, test, type Page } from "@playwright/test";

/** Etapa 24A.3A — catálogo/busca/filtros. Independe de haver produto publicado (vale para o build de E2E e para `pnpm dev`). */
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

test.describe("catálogo — desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("filtros na lateral, estado na URL, chip removível e voltar do navegador", async ({ page }) => {
    await page.goto("/c");
    await expect(page.getByRole("heading", { level: 1, name: "Produtos" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeHidden();              // no desktop não há gaveta
    await page.getByRole("link", { name: /Só disponíveis para compra/ }).click();
    await expect(page).toHaveURL(/\/c\?disp=1$/);
    const chip = page.getByRole("link", { name: "Remover Só disponíveis" });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page).toHaveURL(/\/c$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/c\?disp=1$/);
    await expect(page.getByRole("link", { name: "Remover Só disponíveis" })).toBeVisible();
    await noOverflow(page);
  });

  test("busca pelo formulário vai para /buscar?q= e resultado vazio oferece caminhos", async ({ page }) => {
    await page.goto("/c");
    await page.getByRole("searchbox", { name: "Buscar produtos" }).last().fill("zz-nada-assim");
    await page.getByRole("button", { name: "Buscar" }).click();
    await expect(page).toHaveURL(/\/buscar\?q=zz-nada-assim/);
    await expect(page.getByRole("heading", { name: "Não encontramos produtos para essa busca." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Pedir ajuda para identificar" })).toBeVisible();
    await page.getByRole("link", { name: "Limpar busca" }).click();
    await expect(page).toHaveURL(/\/c$/);
  });

  test("parâmetros inválidos não quebram a página", async ({ page }) => {
    const r = await page.goto("/c?sort=DROP&page=-9&marca=%3Cscript%3E&foo=1");
    expect(r?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Produtos" })).toBeVisible();
    await expect(page.locator("script:not([src])").filter({ hasText: "<script>" })).toHaveCount(0);
  });

  test("categoria usa a mesma base (título, trilha, filtros)", async ({ page }) => {
    await page.goto("/c/placas-receptoras");
    await expect(page.getByRole("heading", { level: 1, name: "Placas receptoras" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Trilha" })).toContainText("Produtos");
    await expect(page.getByRole("heading", { name: "Disponibilidade" })).toBeVisible();
    expect((await page.goto("/c/categoria-que-nao-existe"))?.status()).toBe(404);
  });
});

test.describe("catálogo — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("gaveta de filtros: abre como diálogo, fecha com Esc e devolve o foco; sem overflow", async ({ page }) => {
    await page.goto("/c");
    await noOverflow(page);
    const open = page.getByRole("button", { name: /^Filtros/ });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Filtros" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Categorias" })).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box!.width).toBeLessThan(390);                                                    // não ocupa a tela toda
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
  });

  test("aplicar filtro na gaveta fecha a gaveta e mostra o chip", async ({ page }) => {
    await page.goto("/c");
    await page.getByRole("button", { name: /^Filtros/ }).click();
    await page.getByRole("dialog", { name: "Filtros" }).getByRole("link", { name: /Só disponíveis para compra/ }).click();
    await expect(page).toHaveURL(/disp=1/);
    await expect(page.getByRole("dialog", { name: "Filtros" })).toBeHidden();
    await expect(page.getByRole("button", { name: /^Filtros.*1/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Remover Só disponíveis" })).toBeVisible();
    await noOverflow(page);
  });
});
