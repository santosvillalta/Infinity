import { expect, test, type Page } from "@playwright/test";

/** Arq 41 — "O CLIENTE TEM QUE CONSEGUIR CLICAR NA IMAGEM E EXPANDIR" (dono, 17/11/2026).
 *  Receptora do seed (prepare-preview): várias fotos; a 1ª (/uploads/demo.jpg) pode não existir no E2E, por isso o spec
 *  começa pela miniatura 2 (arquivo da própria marca, que o build serve). */
const PAGE_URL = "/p/receiving-card-dh7508";
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

async function openViewer(page: Page, touch: boolean) {
  await page.goto(PAGE_URL);
  await page.getByRole("button", { name: "Foto 2 de 3" }).click();
  const opener = page.getByRole("button", { name: /para ampliar/ });
  await expect(opener).toBeVisible();
  await (touch ? opener.tap() : opener.click());
  const dialog = page.getByRole("dialog", { name: /Foto ampliada/ });
  await expect(dialog).toBeVisible();
  return { opener, dialog };
}

test.describe("ampliar foto — computador", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("abre, navega, aproxima e fecha por X, Esc, fora e Voltar; foco volta ao botão; fundo travado", async ({ page }) => {
    const { opener, dialog } = await openViewer(page, false);
    await expect(page.getByText("Clique para ampliar")).toBeVisible();            // dica visível sem hover
    await expect(dialog.getByRole("status")).toHaveText("2 de 3");
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe("hidden");
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("status")).toHaveText("3 de 3");
    await dialog.getByRole("button", { name: "Próxima foto" }).click();           // circular
    await expect(dialog.getByRole("status")).toHaveText("1 de 3");
    await dialog.getByRole("button", { name: "Foto anterior" }).click();
    await expect(dialog.getByRole("status")).toHaveText("3 de 3");

    const stage = dialog.getByTestId("photo-viewer-stage");
    const before = await stage.evaluate((e) => e.scrollWidth);
    await dialog.getByRole("button", { name: "Aproximar foto" }).click();
    expect(await stage.evaluate((e) => e.scrollWidth)).toBeGreaterThan(before);
    await expect(dialog.getByRole("region", { name: /Foto aproximada/ })).toBeVisible();   // palco focável para rolar com as setas
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("status")).toHaveText("3 de 3");                         // aproximada: a seta rola a foto, não troca
    await dialog.getByRole("button", { name: "Afastar foto" }).click();
    // duplo clique aproxima e de novo afasta
    await dialog.locator("img").dblclick();
    expect(await stage.evaluate((e) => e.scrollWidth)).toBeGreaterThan(before);
    await dialog.locator("img").dblclick();
    expect(await stage.evaluate((e) => e.scrollWidth)).toBe(before);
    await expect(dialog.getByRole("status")).toHaveText("3 de 3");
    await page.keyboard.press("ArrowRight");                                        // M-1 (r234): afastar com o duplo clique não pode deixar o foco fora do diálogo
    await expect(dialog.getByRole("status")).toHaveText("1 de 3");
    await page.keyboard.press("ArrowLeft");
    await expect(dialog.getByRole("status")).toHaveText("3 de 3");

    // Esc fecha e devolve o foco
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe("hidden");

    // a ampliação lembra a foto escolhida: a galeria mostra a mesma
    await expect(page.getByRole("button", { name: "Foto 3 de 3" })).toHaveAttribute("aria-pressed", "true");

    // X
    await opener.click();
    await dialog.getByRole("button", { name: "Fechar foto ampliada" }).click();
    await expect(dialog).toHaveCount(0);

    // botão Voltar fecha SEM sair da página do produto
    await page.evaluate(() => { (window as unknown as { __m: number }).__m = 1; });
    await opener.click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${PAGE_URL}$`));
    expect(await page.evaluate(() => (window as unknown as { __m?: number }).__m)).toBe(1);   // sem recarregar a página

    // toque fora da foto fecha
    await opener.click();
    await page.mouse.click(6, 150);                                               // área vazia à esquerda da foto (fora das setas, que ficam no meio da altura)
    await expect(dialog).toHaveCount(0);
    await noOverflow(page);
  });

  test("a foto grande só é pedida depois do clique (a tela cheia não está no HTML da página)", async ({ page }) => {
    await page.goto(PAGE_URL);
    await expect(page.locator("dialog")).toHaveCount(0);
    const html = await (await page.request.get(PAGE_URL)).text();
    expect(html).not.toContain("<dialog");
  });
});

async function swipe(page: Page, x0: number, x1: number, y = 420) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  await send("touchStart", x0);
  for (let k = 1; k <= 6; k++) await send("touchMove", x0 + ((x1 - x0) * k) / 6);
  await send("touchEnd");
  await cdp.detach();
}

test.describe("ampliar foto — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("toque abre; dica 'Toque para ampliar' visível; botões de 44 px; Voltar fecha; sem overflow", async ({ page }) => {
    const { opener, dialog } = await openViewer(page, true);
    await expect(dialog.getByRole("status")).toHaveText("2 de 3");
    for (const n of ["Fechar foto ampliada", "Foto anterior", "Próxima foto", "Aproximar foto"]) {
      const b = await dialog.getByRole("button", { name: n }).boundingBox();
      expect(b!.width, n).toBeGreaterThanOrEqual(44);
      expect(b!.height, n).toBeGreaterThanOrEqual(44);
    }
    await dialog.getByRole("button", { name: "Próxima foto" }).tap();
    await expect(dialog.getByRole("status")).toHaveText("3 de 3");
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${PAGE_URL}$`));
    await expect(page.getByText("Toque para ampliar")).toBeVisible();
    await expect(opener).toBeVisible();
    await noOverflow(page);
  });
});

test.describe("ampliar foto — gestos no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("deslizar troca de foto; duplo toque na área vazia aproxima (não fecha); um toque na área vazia fecha", async ({ page }) => {
    const { dialog } = await openViewer(page, true);
    await expect(dialog.getByRole("status")).toHaveText("2 de 3");
    await swipe(page, 300, 80);
    await expect(dialog.getByRole("status")).toHaveText("3 de 3");
    await swipe(page, 80, 300);
    await expect(dialog.getByRole("status")).toHaveText("2 de 3");
    // área vazia (acima da foto, que fica no meio da tela): dois toques rápidos aproximam e a tela continua aberta
    await page.touchscreen.tap(195, 130); await page.waitForTimeout(80); await page.touchscreen.tap(195, 130);
    await page.waitForTimeout(500);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Afastar foto" })).toBeVisible();
    await dialog.getByRole("button", { name: "Afastar foto" }).tap();
    // um toque só na área vazia fecha
    await page.touchscreen.tap(195, 130);
    await expect(dialog).toHaveCount(0);
  });
});
