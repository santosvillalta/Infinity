import { expect, test } from "@playwright/test";
import { adminPage, createInstallation, DESKTOP, examplePhoto, imageStats, PHONE, VIDEO } from "./helpers/trabalhos";

/**
 * TRABALHOS — Arquiteto 30 (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §12): cadastrar uma INSTALAÇÃO, enviar vídeo SEM capa
 * manual (a capa sai sozinha, e não é o quadro preto do começo), trocar a capa escolhendo um quadro do vídeo, publicar e ver em /trabalhos.
 * Roda no GOOGLE CHROME (`channel: "chrome"`): o Chromium do Playwright não tem H.264 e nunca abriria o vídeo (o CI instala o Chrome).
 * O vídeo é desenho com selo EXEMPLO (`tests/fixtures/trabalhos/exemplo-h264.mp4`, gerado por scripts/e2e/make-portfolio-video.ts):
 * 2,5 s, os primeiros 1,2 s PRETOS — a capa antiga (quadro de 1 s) sairia preta.
 * O caso "navegador que não abre o vídeo" usa o Chromium do Playwright de propósito: a tela oferece o quadro e a foto, nunca print.
 */
test.use({ channel: process.env.E2E_VIDEO_CHANNEL || "chrome" });
test.describe.configure({ mode: "serial" });

const caseIds: Record<string, string> = {};

for (const [name, device] of [["computador", DESKTOP], ["celular", PHONE]] as const) {
  test(`${name}: instalação + vídeo sem capa manual → a capa sai sozinha (e não preta); trocar capa por um quadro do vídeo`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { ctx, page } = await adminPage(browser, device);
    const id = caseIds[name] = await createInstallation(page, `Fachada E2E (${name})`);
    const files = page.locator("input[type=file][multiple]");
    await files.nth(0).setInputFiles({ name: "antes.jpg", mimeType: "image/jpeg", buffer: await examplePhoto(page, "ANTES") });
    await expect(page.getByRole("listitem").filter({ hasText: /^Foto ·/ })).toHaveCount(1, { timeout: 30_000 });
    const sent = page.waitForResponse((r) => r.url().endsWith(`/api/painel/trabalhos/${id}/midia`) && r.request().method() === "POST");
    await files.nth(1).setInputFiles({ name: "video-do-celular.mp4", mimeType: "video/mp4", buffer: VIDEO });
    const res = await sent;
    expect(res.status(), await res.text()).toBe(200);
    const item = page.getByRole("listitem").filter({ hasText: /^Vídeo ·/ });
    await expect(item).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByText("Escolha a capa do vídeo")).toHaveCount(0);                // ninguém precisou escolher capa
    const poster = await item.locator("video").getAttribute("poster");
    expect(poster).toMatch(/\?v=capa&c=[0-9a-f]{10}$/);
    const auto = await imageStats(page, poster!);
    expect(auto.mean, "a capa automática não pode ser o quadro preto do começo").toBeGreaterThan(30);
    expect(auto.sd).toBeGreaterThan(10);

    // trocar capa: o próprio vídeo aparece; para no 2º segundo e usa o quadro
    await item.getByRole("button", { name: "Trocar capa" }).click();
    const player = item.getByLabel("Vídeo para escolher o quadro da capa");
    await expect(player).toBeVisible();
    await player.evaluate(async (v: HTMLVideoElement) => {
      if (v.readyState < 2) await new Promise((r) => v.addEventListener("loadeddata", r, { once: true }));
      v.currentTime = 2; await new Promise((r) => v.addEventListener("seeked", r, { once: true }));
    });
    const swapped = page.waitForResponse((r) => r.url().endsWith("/capa") && r.request().method() === "POST");
    await item.getByRole("button", { name: "Usar este quadro como capa" }).click();
    expect((await swapped).status()).toBe(200);
    await expect(page.getByText("Capa trocada.")).toBeVisible();
    await expect.poll(async () => page.getByRole("listitem").filter({ hasText: /^Vídeo ·/ }).locator("video").getAttribute("poster")).not.toBe(poster);
    const now = await page.getByRole("listitem").filter({ hasText: /^Vídeo ·/ }).locator("video").getAttribute("poster");
    expect((await imageStats(page, now!)).mean).toBeGreaterThan(30);

    // publicar (com a confirmação) e conferir na loja
    await page.getByLabel(/Conferi: não aparece rosto/).last().check();
    await page.getByRole("button", { name: "Publicar na loja" }).click();
    await expect(page.getByText(/Publicado: o trabalho já aparece/)).toBeVisible();
    await ctx.close();
  });
}

test("loja: /trabalhos mostra a instalação com o filtro por tipo; a página de Manutenção não; a página do trabalho usa os nomes da instalação", async ({ page }) => {
  await page.goto("/trabalhos");
  await expect(page.getByRole("heading", { level: 1, name: "Projetos da Infinity" })).toBeVisible();
  await expect(page).toHaveTitle("Projetos de instalação de painéis de LED");
  const card = page.getByRole("article").filter({ hasText: /Fachada E2E \(computador\)/ });
  await expect(card).toBeVisible();
  await expect(card.getByText("Instalação", { exact: true })).toBeVisible();
  await expect(card.getByRole("link")).toHaveCount(1);                                       // R-226: cartão compacto, um link só
  await expect(card.locator("video")).toHaveCount(0);                                        // na lista o vídeo é só a capa
  await expect(card.getByText("Necessidade:")).toHaveCount(0);                               // os textos ficam na página do projeto
  await page.goto("/trabalhos?tipo=instalacao");
  await expect(page.getByRole("link", { name: /Fachada E2E \(celular\)/ })).toBeVisible();
  await page.goto("/manutencao");
  await expect(page.getByText(/Fachada E2E/)).toHaveCount(0);
  await page.goto("/trabalhos");
  await card.getByRole("link", { name: /Fachada E2E \(computador\)/ }).click();
  await expect(page.getByRole("heading", { name: "O que o cliente precisava" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "O que foi feito" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Trilha de navegação" }).getByRole("link", { name: "Projetos" })).toBeVisible();
});

for (const [name, device] of [["computador", DESKTOP], ["celular", PHONE]] as const) {
  test(`${name}: tipos de serviço editáveis — criar, renomear, aparecer no cadastro, desativar e excluir (sem uso)`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, page } = await adminPage(browser, device);
    const nome = `Locação E2E ${name}`;
    await page.goto("/admin/trabalhos/tipos");
    await expect(page.getByRole("heading", { level: 1, name: "Tipos de serviço" })).toBeVisible();
    await page.getByLabel("Nome", { exact: true }).first().fill(nome);
    await page.getByRole("button", { name: "Criar tipo" }).click();
    await expect(page.getByText("Tipo criado.")).toBeVisible();
    const card = page.getByRole("listitem").filter({ hasText: nome });
    await card.getByLabel("Nome").fill(`${nome} (renomeado)`);
    await card.getByRole("button", { name: /^Salvar o tipo/ }).click();
    await expect(page.getByText("Tipo salvo.")).toBeVisible();
    await page.getByLabel("Nome", { exact: true }).first().fill(`${nome.toUpperCase()} (RENOMEADO)`);   // duplicado (só muda a caixa)
    await page.getByRole("button", { name: "Criar tipo" }).click();
    await expect(page.getByText(/Já existe um tipo chamado/)).toBeVisible();
    await page.goto("/admin/trabalhos/novo");
    await expect(page.getByText(`${nome} (renomeado)`, { exact: true })).toBeVisible();      // vira opção no cadastro na hora
    await page.goto("/admin/trabalhos/tipos");
    const renamed = page.getByRole("listitem").filter({ hasText: `${nome} (renomeado)` });
    await renamed.getByRole("button", { name: "Desativar" }).click();
    await expect(page.getByText(/Tipo desativado/)).toBeVisible();
    await page.goto("/admin/trabalhos/novo");
    await expect(page.getByText(`${nome} (renomeado)`, { exact: true })).toHaveCount(0);
    await page.goto("/admin/trabalhos/tipos");
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("listitem").filter({ hasText: `${nome} (renomeado)` }).getByRole("button", { name: "Excluir" }).click();
    await expect(page.getByText("Tipo excluído.")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Instalação" }).getByText(/Em uso: para excluir/)).toBeVisible();   // em uso não sai
    await ctx.close();
  });
}
