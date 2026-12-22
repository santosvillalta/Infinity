import { expect, test } from "@playwright/test";
import { adminPage, DESKTOP, PHONE, VIDEO } from "./helpers/trabalhos";

/**
 * VÍDEO NO PRODUTO (VIDEO_NO_PRODUTO.md; r257 V-3): a página abre SEM `<video>` e sem baixar o arquivo; tocar na miniatura mostra o vídeo.
 * Roda no Google Chrome (H.264), como o `trabalhos.spec.ts`. O vídeo de EXEMPLO sai do produto no fim (o produto é de todos os testes).
 */
test.use({ channel: process.env.E2E_VIDEO_CHANNEL || "chrome" });

const ALT = "E2E: video do produto";

test("produto com vídeo abre com 0 <video>; tocar na miniatura mostra o vídeo", async ({ browser }) => {
  test.setTimeout(150_000);
  const { ctx: adminCtx, page: admin } = await adminPage(browser, DESKTOP);
  await admin.goto("/admin/produtos?q=PIX-P39-OUT");
  await admin.locator("main a[href^='/admin/produtos/']").filter({ hasText: /Pixel/i }).first().click();
  await admin.waitForURL(/\/admin\/produtos\/[0-9a-f-]{36}/);
  const id = /produtos\/([0-9a-f-]{36})/.exec(admin.url())![1];
  await admin.goto(`/admin/produtos/${id}?aba=fotos`);
  await admin.waitForLoadState("networkidle");
  await admin.getByPlaceholder(/Ex\.: Instalação/).fill(ALT);
  const sent = admin.waitForResponse((r) => r.url().endsWith(`/api/painel/produtos/${id}/videos`) && r.request().method() === "POST", { timeout: 60_000 });
  await admin.locator("input[type=file][accept*='video']").setInputFiles({ name: "exemplo.mp4", mimeType: "video/mp4", buffer: VIDEO });
  expect((await sent).status()).toBe(200);
  try {
    const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: "pt-BR", ...PHONE });
    const page = await ctx.newPage();
    let fileRequests = 0; page.on("request", (r) => { if (/\/produto-video\/[0-9a-f-]{36}$/.test(r.url())) fileRequests++; });
    await page.goto("/p/pixel-led-p3-9-outdoor", { waitUntil: "load" });
    await page.waitForLoadState("networkidle");
    const thumb = page.getByRole("button", { name: new RegExp(`^Vídeo \\d+ de \\d+: ${ALT}`) });
    await expect(thumb).toBeVisible();
    await expect(page.locator("video")).toHaveCount(0);
    expect(fileRequests, "o arquivo do vídeo não é pedido antes de a pessoa escolher").toBe(0);
    const refuse = page.getByRole("button", { name: "Recusar estatística" }); if (await refuse.count()) await refuse.click();
    await thumb.click();
    await expect(page.locator("video")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^Pausar o vídeo/ })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => fileRequests).toBeGreaterThan(0);
    await ctx.close();
  } finally {
    await admin.goto(`/admin/produtos/${id}?aba=fotos`);
    admin.once("dialog", (d) => d.accept());
    await admin.getByRole("listitem").filter({ has: admin.locator(`input[value="${ALT}"]`) }).getByRole("button", { name: "Remover" }).click();
    await expect(admin.getByText("Vídeo removido.")).toBeVisible({ timeout: 20_000 });
    await adminCtx.close();
  }
});
