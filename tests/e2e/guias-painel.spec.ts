/**
 * Guias no painel (docs/03-funcionalidades/GUIAS.md §PR B), no celular (390) e no computador (1366): conferir, salvar rascunho (a loja
 * não muda), publicar com o código, ver na loja, trocar o endereço (308) e tirar do ar (404). Cada largura usa um rascunho diferente.
 * `SHOTS_DIR` = pasta das fotos (só na entrega; no CI não grava nada).
 */
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

const SHOTS = process.env.SHOTS_DIR;
const VIEWS = [
  { name: "390", viewport: { width: 390, height: 844 }, mobile: true, guide: "faixa-apagada-painel-de-led", title: "Faixa apagada no painel de LED" },
  { name: "1366", viewport: { width: 1366, height: 900 }, mobile: false, guide: "qual-ci-o-modulo-usa", title: "Qual CI o módulo usa" },
] as const;

async function shot(page: Page, name: string, fullPage = true) {
  if (!SHOTS) return;
  await page.waitForTimeout(600);                                          // o painel devolve a rolagem depois de salvar
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));                        // a barra lateral e a prévia são fixas
  // no celular, a tela fica alta durante a foto: assim as barras fixas saem no lugar, e não no meio da imagem
  const size = page.viewportSize()!;
  const tall = fullPage && size.width < 1024;
  if (tall) await page.setViewportSize({ width: size.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${SHOTS}/${name}-${scheme === "light" ? "claro" : "escuro"}.png`, fullPage, animations: "disabled" });
  }
  if (tall) await page.setViewportSize(size);
  await page.emulateMedia({ colorScheme: "light" });
}
const status = async (page: Page, path: string) => (await page.request.get(path, { maxRedirects: 0 })).status();
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

for (const v of VIEWS) test.describe(`guias no painel — ${v.name}`, () => {
  test.use({ viewport: v.viewport, hasTouch: v.mobile, isMobile: v.mobile });

  test("conferir, salvar, publicar, trocar o endereço e tirar do ar", async ({ page }) => {
    test.setTimeout(180_000);
    await staffLogin(page, E2E_STAFF.admin);
    await page.goto("/admin/guias");
    await expect(page.getByRole("heading", { level: 1, name: "Guias" })).toBeVisible();
    const card = page.getByRole("region", { name: new RegExp(v.title.slice(0, 12)) });
    await expect(card).toContainText("Falta conferir");
    await noSideScroll(page);
    await shot(page, `painel-lista-${v.name}`);
    await card.getByRole("link", { name: "Abrir e conferir" }).click();

    // nada publicado: a loja não tem a página, e o botão está travado
    await expect(page.getByRole("heading", { name: "Confira antes de publicar" })).toBeVisible();
    const publish = page.getByRole("button", { name: "Publicar", exact: true }).last();
    await expect(publish).toBeDisabled();
    expect(await status(page, `/guias/${v.guide}`)).toBe(404);
    await noSideScroll(page);

    // prévia: mostra o que está na tela, sem salvar
    const title = page.getByLabel("Título da página");
    await title.fill(`${v.title} — prévia`);
    await expect(page.getByTestId("situacao")).toContainText("não salvas");
    if (v.mobile) await page.getByRole("button", { name: "Prévia", exact: true }).click();
    await expect(page.frameLocator('iframe[title="Prévia do guia"]').getByRole("heading", { level: 1 })).toHaveText(`${v.title} — prévia`);
    const preview = page.getByRole("region", { name: "Prévia ao vivo" });
    const frame = page.frameLocator('iframe[title="Prévia do guia"]');
    await preview.getByRole("button", { name: "Cartão na lista" }).click();
    await expect(frame.getByText("Ler o guia")).toBeVisible();
    await preview.getByRole("button", { name: "Página", exact: true }).click();
    await preview.getByRole("button", { name: "Escuro" }).click();
    await expect(preview.getByRole("button", { name: "Escuro" })).toHaveAttribute("aria-pressed", "true");
    if (!v.mobile) { await preview.getByRole("button", { name: "Computador" }).click(); await expect(frame.getByRole("heading", { level: 1 })).toBeVisible(); await noSideScroll(page); }
    await preview.getByRole("button", { name: "Ampliar" }).click();
    await expect(preview.getByRole("button", { name: "Fechar" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(preview.getByRole("button", { name: "Ampliar" })).toBeVisible();
    await expect(page.getByLabel("Título da página")).toHaveValue(`${v.title} — prévia`);
    if (v.mobile) { await noSideScroll(page); await shot(page, `painel-previa-${v.name}`, false); await page.getByRole("button", { name: "Editar", exact: true }).click(); }
    await title.fill(v.title);

    // "não" segura; depois "sim" em tudo libera
    const checks = page.locator('[data-testid^="conferencia-"]');
    const total = await checks.count();
    expect(total).toBeGreaterThan(0);
    await checks.first().getByRole("button", { name: "Não, vou mudar o texto" }).click();
    await expect(checks.first()).toContainText("Respondido “Não”");
    for (let i = 0; i < total; i++) {
      await checks.nth(i).getByRole("button", { name: "Sim, está certo" }).click();
      await expect(checks.nth(i)).toContainText("Respondido “Sim”");
    }
    await expect(publish).toBeEnabled();

    // salvar rascunho: a loja continua igual, e a tela não perde o lugar
    await page.getByRole("button", { name: "Salvar rascunho" }).last().click();
    await expect(page.getByText("Rascunho salvo. A loja não mudou.")).toBeVisible();
    expect(await status(page, `/guias/${v.guide}`)).toBe(404);
    await shot(page, `painel-editor-${v.name}`);

    // publicar: pede o código do aplicativo
    await fillStepUp(page);
    await publish.click();
    await expect(page.getByText("Publicado. O guia já está na loja.")).toBeVisible();
    await expect(page.getByTestId("situacao")).toContainText("A loja mostra esta versão");
    await page.goto(`/guias/${v.guide}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(v.title);
    await shot(page, `loja-guia-publicado-${v.name}`);

    // rascunho por cima de publicado: a loja segue com a versão publicada
    await page.goto("/admin/guias");
    await page.getByRole("region", { name: new RegExp(v.title.slice(0, 12)) }).getByRole("link", { name: "Editar" }).click();
    await page.getByLabel("Título da página").fill("Título só no rascunho");
    await page.getByRole("button", { name: "Salvar rascunho" }).last().click();
    await expect(page.getByText("Rascunho salvo. A loja não mudou.")).toBeVisible();
    expect(await (await page.request.get(`/guias/${v.guide}`)).text()).not.toContain("Título só no rascunho");

    // trocar o endereço: o antigo leva ao novo
    await page.getByLabel("Título da página").fill(v.title);
    const next = `${v.guide}-novo`;
    await page.getByRole("textbox", { name: /Endereço do guia/ }).fill(next);
    await fillStepUp(page);
    await publish.click();
    await expect(page.getByText("Publicado. O guia já está na loja.")).toBeVisible();
    const old = await page.request.get(`/guias/${v.guide}`, { maxRedirects: 0 });
    expect(old.status()).toBe(308);
    expect(old.headers()["location"]).toContain(`/guias/${next}`);
    expect(await status(page, `/guias/${next}`)).toBe(200);

    // textos que levam aos guias
    await page.goto("/admin/guias/textos");
    await expect(page.getByRole("heading", { level: 1, name: "Textos que levam aos guias" })).toBeVisible();
    await noSideScroll(page);
    await shot(page, `painel-textos-${v.name}`);
    await page.getByRole("textbox", { name: /^Nome do link no rodapé/ }).fill("Guias");
    await fillStepUp(page);
    await page.getByRole("button", { name: "Salvar na loja" }).last().click();
    await expect(page.getByText("Textos salvos na loja.")).toBeVisible();

    // tirar do ar: 404 no novo e no antigo
    await page.goto("/admin/guias");
    const live = page.getByRole("region", { name: new RegExp(v.title.slice(0, 12)) });
    await shot(page, `painel-lista-publicado-${v.name}`);
    await live.getByText("Tirar do ar", { exact: true }).click();
    await live.getByRole("button", { name: "Tirar do ar agora" }).click();
    await expect(page.getByText("Guia fora do ar.")).toBeVisible();
    expect(await status(page, `/guias/${next}`)).toBe(404);
    expect(await status(page, `/guias/${v.guide}`)).toBe(404);
  });

  test("criar, ordenar, arquivar e recuperar", async ({ page }) => {
    await staffLogin(page, E2E_STAFF.admin);
    await page.goto("/admin/guias");
    await page.getByRole("button", { name: "Novo guia", exact: true }).click();   // exato: com guias já criadas por outros testes, "Subir/Descer: Novo guia" também casam
    await expect(page).toHaveURL(/\/admin\/guias\/(?!textos)[^/]+$/);
    const title = `Guia de teste ${v.name}`;
    await page.getByLabel("Título da página").fill(title);
    // sair com mudança não salva pergunta antes; recusar mantém o que foi digitado
    page.once("dialog", (d) => void d.dismiss());
    await page.getByRole("link", { name: "Guias", exact: true }).first().click();
    await expect(page.getByLabel("Título da página")).toHaveValue(title);
    await page.getByRole("button", { name: "Salvar rascunho" }).last().click();
    await expect(page.getByText("Rascunho salvo. A loja não mudou.")).toBeVisible();

    await page.goto("/admin/guias");
    const titles = page.locator("main li h2");
    await expect(titles.last()).toHaveText(title);
    await expect(page.getByRole("region", { name: title })).toContainText("Ainda não foi publicado.");
    await page.getByRole("button", { name: `Subir: ${title}` }).click();
    await expect(page.getByText("Ordem salva.")).toBeVisible();
    await expect(titles.last()).not.toHaveText(title);
    await page.getByRole("button", { name: `Descer: ${title}` }).click();
    await expect(titles.last()).toHaveText(title);

    await page.getByRole("region", { name: title }).getByRole("button", { name: "Arquivar" }).click();
    await expect(page.getByText("Guia arquivado.")).toBeVisible();
    await expect(page.getByRole("region", { name: title })).toHaveCount(0);
    await page.getByRole("link", { name: /^Arquivados/ }).click();
    await page.getByRole("region", { name: title }).getByRole("button", { name: "Recuperar" }).click();
    await expect(page.getByText("Guia recuperado como rascunho.")).toBeVisible();
  });

  // r266: internet que cai (M-1), "Ir"/Enter no campo do código (B-2), sair dos Textos sem salvar (B-3) e resposta × frase (B-1)
  const OFFLINE = "Não deu para enviar. O que você digitou continua aqui. Confira a internet e tente de novo. Se continuar, entre no painel em outra aba e tente outra vez; se ainda falhar, copie o seu texto e recarregue esta página.";
  const cut = (page: Page) => page.route("**/admin/guias/**", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  const open = async (page: Page, name: RegExp) => {
    await page.goto("/admin/guias");
    await page.getByRole("region", { name }).getByRole("link", { name: /^(Editar|Abrir e conferir)$/ }).click();
    await expect(page.getByLabel("Título da página")).toBeVisible();
  };
  const sayYes = async (page: Page) => {
    const checks = page.locator('[data-testid^="conferencia-"]');
    for (let i = 0; i < (await checks.count()); i++) {
      await checks.nth(i).getByRole("button", { name: "Sim, está certo" }).click();
      await expect(checks.nth(i).getByRole("button", { name: "Sim, está certo" })).toHaveAttribute("aria-pressed", "true");
    }
  };

  test("sem internet o texto fica na tela, e Enter no código publica", async ({ page }) => {
    test.setTimeout(150_000);
    await staffLogin(page, E2E_STAFF.admin);
    await open(page, /P2\.5/);
    await sayYes(page);
    const title = page.getByLabel("Título da página");
    const original = await title.inputValue();
    await title.fill("Texto que não pode sumir");
    await cut(page);
    await page.getByRole("button", { name: "Salvar rascunho" }).last().click();
    await expect(page.getByText(OFFLINE).first()).toBeVisible();
    await expect(title).toHaveValue("Texto que não pode sumir");
    await page.locator('[data-testid^="conferencia-"]').first().getByRole("button", { name: "Não, vou mudar o texto" }).click();
    await expect(page.getByText(OFFLINE).first()).toBeVisible();
    await fillStepUp(page);
    await page.getByRole("button", { name: "Publicar", exact: true }).last().click();
    await expect(page.getByText(OFFLINE).first()).toBeVisible();
    await expect(title).toHaveValue("Texto que não pode sumir");
    await page.unroute("**/admin/guias/**");

    await title.fill(original);
    await fillStepUp(page);
    await page.locator("#su-guia").press("Enter");
    await expect(page.getByText("Publicado. O guia já está na loja.")).toBeVisible();
    await expect(page.getByText("Rascunho salvo. A loja não mudou.")).toHaveCount(0);

    await page.goto("/admin/guias");
    const card = page.getByRole("region", { name: /P2\.5/ });
    await card.getByText("Tirar do ar", { exact: true }).click();
    await card.getByRole("button", { name: "Tirar do ar agora" }).click();
    await expect(page.getByText("Guia fora do ar.")).toBeVisible();
  });

  // r266b B-5: no celular o aviso do topo fica fora da tela; o erro da resposta aparece no próprio item, anunciado uma vez só
  test("o erro ao responder um item aparece dentro dele", async ({ page }) => {
    await staffLogin(page, E2E_STAFF.admin);
    await open(page, /P2\.5/);
    await cut(page);
    const item = page.locator('[data-testid^="conferencia-"]').last();
    await item.getByRole("button", { name: "Não, vou mudar o texto" }).click();
    const announced = page.getByRole("alert").filter({ hasText: "O que você digitou continua aqui" });
    await expect(item.getByRole("alert")).toContainText("O que você digitou continua aqui");
    await expect(item.getByRole("alert")).toBeInViewport({ ratio: 1 });
    await expect(announced).toHaveCount(1);
    await page.getByRole("button", { name: "Salvar rascunho" }).last().click();   // salvar: o aviso sai do item e segue um só
    await expect(item.getByRole("alert")).toHaveCount(0);
    await expect(announced).toHaveCount(1);
  });

  test("a frase que entra pede nova resposta; os Textos avisam antes de sair", async ({ page }) => {
    test.setTimeout(150_000);
    await staffLogin(page, E2E_STAFF.admin);
    await open(page, /Faixa apagada/);
    await sayYes(page);
    const item = page.locator('[data-testid^="conferencia-"]').filter({ hasText: "Acrescentar a frase" }).or(page.locator('[data-testid^="conferencia-"]').filter({ hasText: "A frase está no texto" }));
    const add = item.getByRole("button", { name: "Acrescentar a frase" });
    if (await add.count()) {                                          // a primeira largura acrescenta; a segunda já acha a frase
      await add.click();
      await expect(item.getByRole("button", { name: "Sim, está certo" })).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByRole("button", { name: "Publicar", exact: true }).last()).toBeDisabled();
      await item.getByRole("button", { name: "Sim, está certo" }).click();
      await expect(item.getByRole("button", { name: "Sim, está certo" })).toHaveAttribute("aria-pressed", "true");
      await page.reload();
      await expect(item).toContainText("A frase está no texto");
      await expect(item.getByRole("button", { name: "Sim, está certo" })).toHaveAttribute("aria-pressed", "true");
    }
    await page.getByLabel("Título da página").fill("Outro título");
    await expect(page.getByText("O texto mudou depois desta resposta").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Publicar", exact: true }).last()).toBeEnabled();

    page.once("dialog", (d) => void d.accept());                      // sai do editor sem salvar o título de teste
    await page.goto("/admin/guias/textos");
    const intro = page.getByRole("textbox", { name: /^Abertura/ });
    await intro.fill("Abertura que não pode sumir.");
    let asked = false;
    page.once("dialog", (d) => { asked = true; void d.dismiss(); });
    await page.getByRole("link", { name: "Guias", exact: true }).first().click();
    await expect.poll(() => asked).toBe(true);
    await expect(intro).toHaveValue("Abertura que não pode sumir.");
    await cut(page);
    await fillStepUp(page);
    await page.getByRole("button", { name: "Salvar na loja" }).last().click();
    await expect(page.getByText(OFFLINE).first()).toBeVisible();
    await expect(intro).toHaveValue("Abertura que não pode sumir.");
  });
});
