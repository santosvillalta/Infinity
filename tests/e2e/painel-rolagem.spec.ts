import { expect, test, type Locator, type Page } from "@playwright/test";
import { adminPage, examplePhoto, PHONE } from "./helpers/trabalhos";

/**
 * A página do painel não sobe sozinha (docs/03-funcionalidades/PAINEL_ROLAGEM.md): enviar, reordenar e remover foto na aba Fotos.
 * Antes da correção, "reordenar" deixava a tela no topo. Só mexe nas fotos de EXEMPLO que ele mesmo envia (o produto é de todos os testes).
 */
const ALT = "E2E: rolagem";
const SIZES = [["celular 390", PHONE], ["computador 1366", { viewport: { width: 1366, height: 768 } }]] as const;
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** deixa o botão a 200 px do alto, para o clique do teste não rolar a tela; devolve a posição */
async function aim(page: Page, target: Locator) {
  const top = await target.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await page.evaluate((t) => window.scrollTo({ top: t - 200, behavior: "instant" }), top);
  const at = await scrollY(page);
  expect(at, "a tela precisa estar rolada para o teste valer").toBeGreaterThan(50);
  return at;
}

for (const [name, size] of SIZES) {
  test(`${name}: enviar, reordenar e remover foto não jogam a tela para o topo`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { ctx, page } = await adminPage(browser, size);
    await page.goto("/admin/produtos?q=PIX-P39-OUT");
    await page.locator("main a[href^='/admin/produtos/']").filter({ hasText: /Pixel/i }).first().click();
    await page.waitForURL(/\/admin\/produtos\/[0-9a-f-]{36}/);
    const url = `/admin/produtos/${/produtos\/([0-9a-f-]{36})/.exec(page.url())![1]}?aba=fotos`;
    await page.goto(url); await page.waitForLoadState("networkidle");
    const mine = page.getByRole("listitem").filter({ has: page.locator(`img[alt="${ALT}"]`) });
    const removeOne = async () => {
      const button = mine.last().getByRole("button", { name: "Remover" });
      const before = await aim(page, button); const count = await mine.count();
      page.once("dialog", (d) => void d.accept());
      await button.click();
      await expect(mine).toHaveCount(count - 1, { timeout: 30_000 });
      await page.waitForTimeout(500);
      expect(await scrollY(page), "remover: a tela não pode voltar ao topo").toBeGreaterThan(Math.max(0, before - 400));
    };
    try {
      await page.locator('input[name="file"][accept*="image/png"]').setInputFiles([
        { name: "rolagem-1.jpg", mimeType: "image/jpeg", buffer: await examplePhoto(page, "um") },
        { name: "rolagem-2.jpg", mimeType: "image/jpeg", buffer: await examplePhoto(page, "dois") },
      ]);
      await page.getByLabel("Descrição da foto (opcional)").fill(ALT);
      const send = page.getByRole("button", { name: "Enviar 2 fotos" });
      let before = await aim(page, send);
      await send.click();
      await expect(mine).toHaveCount(2, { timeout: 60_000 });
      await page.waitForTimeout(500);
      expect(await scrollY(page), "enviar: a tela não pode subir").toBeGreaterThanOrEqual(before - 5);

      const up = mine.last().getByRole("button", { name: /^Mover foto \d+ para antes$/ });
      before = await aim(page, up);
      await up.click();
      await expect(page.getByText("Ordem das fotos atualizada.")).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(500);
      expect(Math.abs((await scrollY(page)) - before), `reordenar: a tela estava em ${before}`).toBeLessThanOrEqual(5);

      await removeOne();
      await removeOne();
    } finally {
      await page.goto(url);
      while (await mine.count()) {
        const count = await mine.count();
        page.once("dialog", (d) => void d.accept());
        await mine.last().getByRole("button", { name: "Remover" }).click();
        await expect(mine).toHaveCount(count - 1, { timeout: 30_000 });
      }
      await ctx.close();
    }
  });
}

/** r259 (M-2 e M-3): no navegador, a recusa mostra a mensagem na tela; remover perto do fim não joga a tela para o topo. */
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const REFUSED = "O fim precisa ser no mesmo dia ou depois do início.";

for (const [name, size] of SIZES) {
  test(`${name}: data recusada mostra a mensagem; data removida perto do fim não joga a tela para o topo`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { ctx, page } = await adminPage(browser, size);
    const title = `E2E rolagem ${name} ${Date.now().toString(36)}`;
    await page.goto("/admin/promocoes?aba=calendario"); await page.waitForLoadState("networkidle");
    const box = page.locator("details", { hasText: "Adicionar data ao calendário" }).last();
    const go = box.getByRole("button", { name: "Adicionar data" });
    const item = page.getByRole("list", { name: "Datas" }).getByRole("listitem").filter({ hasText: title });
    const fill = async (from: string, to: string) => {
      await box.getByLabel("Nome").fill(title); await box.getByLabel("Início").fill(from); await box.getByLabel("Fim").fill(to);
      await box.getByLabel("Entendi o que vai mudar").check(); await expect(go).toBeEnabled();
    };
    try {
      await fill(day(364), day(354));                                   // fim antes do início: o servidor recusa
      await aim(page, go); await go.click();
      await page.waitForURL(/[?&]erro=/); await page.waitForTimeout(700);
      await expect(page.getByText(REFUSED).first(), "a mensagem da recusa tem de estar na tela").toBeInViewport();
      expect(await scrollY(page), "recusa: a tela fica no topo, sem devolver a posição de antes").toBe(0);

      await fill(day(364), day(364));                                   // a mais distante que a lista mostra: fica no fim
      await go.click();
      await expect(item).toHaveCount(1, { timeout: 30_000 });
      await page.waitForTimeout(1_500);                                 // a tela já devolveu a posição antes de o teste rolar de novo
      const remove = item.getByRole("button", { name: "Remover do calendário" });
      const before = await aim(page, remove);
      await remove.click();
      await expect(page.getByText("Data removida do calendário.")).toBeVisible({ timeout: 30_000 });
      await expect(item).toHaveCount(0);
      await page.waitForTimeout(700);
      const { y, max } = await page.evaluate(() => ({ y: Math.round(window.scrollY), max: Math.round(document.documentElement.scrollHeight - window.innerHeight) }));
      expect(Math.abs(y - Math.min(before, max)), `remover: estava em ${before}, ficou em ${y}, fim em ${max}`).toBeLessThanOrEqual(5);
    } finally {
      await page.goto("/admin/promocoes?aba=calendario");
      while (await item.count()) {
        await item.first().getByRole("button", { name: "Remover do calendário" }).click();
        await page.waitForLoadState("networkidle");
      }
      await ctx.close();
    }
  });
}
