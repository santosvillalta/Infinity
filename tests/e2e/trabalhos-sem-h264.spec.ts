import { expect, test } from "@playwright/test";
import { adminPage, createInstallation, examplePhoto, PHONE, VIDEO } from "./helpers/trabalhos";

/**
 * TRABALHOS — navegador que NÃO abre o vídeo H.264 (TRABALHOS_E_MANUTENCAO.md §12): o Chromium do Playwright (sem H.264), como o iPhone em
 * que a capa automática antiga falhava. Arquivo PRÓPRIO porque o `trabalhos.spec.ts` usa o Google Chrome (`channel`), e o navegador só se
 * troca por arquivo. A tela pede o quadro do próprio vídeo ou uma foto — nunca print — e o vídeo sobe UMA vez.
 */
test("navegador que NÃO abre o vídeo (Chromium sem H.264, como o iPhone que falhava): a tela pede o quadro ou uma foto — nunca print — e envia uma vez", async ({ browser }) => {
  test.setTimeout(150_000);
  const { ctx, page } = await adminPage(browser, PHONE);
  expect(await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"')), "este navegador não pode abrir H.264").toBe("");
  const id = await createInstallation(page, "Fachada E2E (sem H.264)");
  let posts = 0; page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith(`/api/painel/trabalhos/${id}/midia`)) posts++; });
  await page.locator("input[type=file][multiple]").nth(0).setInputFiles({ name: "video.mp4", mimeType: "video/mp4", buffer: VIDEO });
  await expect(page.getByText("Escolha a capa do vídeo")).toBeVisible({ timeout: 60_000 });
  expect(posts, "o vídeo não é enviado antes de ter capa").toBe(0);
  await expect(page.getByRole("button", { name: "Usar este quadro como capa" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Escolher uma foto" }).click();
  await (await chooser).setFiles({ name: "capa.jpg", mimeType: "image/jpeg", buffer: await examplePhoto(page, "CAPA") });
  await expect(page.getByRole("listitem").filter({ hasText: /^Vídeo ·/ })).toHaveCount(1, { timeout: 30_000 });
  expect(posts).toBe(1);
  await ctx.close();
});
