import { expect, test, type Page } from "@playwright/test";

/**
 * R-228 (docs/03-funcionalidades/MANUTENCAO_CELULAR.md) — /manutencao mais curta no celular, a MESMA ordem nos dois tamanhos.
 * Celular: blocos de leitura em `<details>` fechados (toque ≥ 44 px) e `#pacotes` abre os pacotes. Computador: tudo aberto, sem botão de abrir/fechar.
 * O formulário não muda (o fluxo completo continua em manutencao.spec.ts). Nada é enviado nem gravado aqui.
 */
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
const ORDER = ["trabalhos", "sintomas-titulo", "solicitar", "como-titulo", "formas-titulo", "pacotes", "conserta-titulo", "quem-titulo", "faq-titulo", "final-titulo"];
const orderOf = (page: Page) => page.evaluate((ids) => {
  const y = (id: string) => { const e = document.getElementById(id); return e ? e.getBoundingClientRect().top + scrollY : null; };
  return ids.map((id) => [id, y(id)] as const).filter(([, v]) => v !== null) as Array<[string, number]>;
}, ORDER);

test.describe("manutenção R-228 — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("ordem das seções: sintomas → formulário → Como funciona → Duas formas → Pacotes → O que a gente conserta → Para qualquer negócio → Perguntas → chamada", async ({ page }) => {
    await page.goto("/manutencao");
    const found = await orderOf(page);
    const ids = found.map(([id]) => id);
    for (const must of ["sintomas-titulo", "solicitar", "como-titulo", "formas-titulo", "conserta-titulo", "quem-titulo", "faq-titulo", "final-titulo"]) expect(ids, must).toContain(must);
    const ys = found.map(([, v]) => v);
    expect(ys, "as seções aparecem de cima para baixo na ordem do desenho").toEqual([...ys].sort((a, b) => a - b));
    expect(ids.indexOf("solicitar")).toBeLessThan(ids.indexOf("como-titulo"));
    await noOverflow(page);
  });

  test("blocos de leitura vêm fechados, com toque ≥ 44 px, e abrem ao tocar; o texto está no HTML mesmo fechado", async ({ page }) => {
    await page.goto("/manutencao");
    const details = page.locator("details.st-collapse");
    expect(await details.count()).toBeGreaterThanOrEqual(11);                      // 5 passos + avulso + formas + pacotes + incluem + 5 consertos (sem pacotes: menos)
    expect(await page.locator("details.st-collapse[open]").count()).toBe(0);
    const html = await page.content();
    expect(html).toContain("Você conta e manda fotos");                           // texto de um passo fechado continua no HTML
    const summaries = page.locator("details.st-collapse > summary");
    for (const i of [0, 1, 2]) expect((await summaries.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const first = details.first();
    await first.locator("> summary").scrollIntoViewIfNeeded();
    await first.locator("> summary").click();
    await expect(first).toHaveAttribute("open", "");
    await first.locator("> summary").click();
    await expect(first).not.toHaveAttribute("open", "");
  });

  test("#pacotes abre os pacotes (e só eles), pelo endereço e pelo botão \"Ver os pacotes\"", async ({ page }) => {
    await page.goto("/manutencao#pacotes");                                      // endereço aberto direto (o que um link ou e-mail faz)
    test.skip((await page.locator("#pacotes").count()) === 0, "sem pacotes publicados neste banco");
    await expect(page.locator("#pacotes details.st-collapse[data-anchor-open][open]").first()).toBeVisible({ timeout: 20_000 });
    const plans = await page.locator("#pacotes details.st-collapse[data-anchor-open]").count();
    expect(await page.locator("#pacotes details.st-collapse[data-anchor-open][open]").count()).toBe(plans);
    await expect(page.locator("#pacotes").getByText("Preço sob consulta").first()).toBeVisible();
    await page.goto("/manutencao");
    await page.waitForLoadState("networkidle");                                    // depois da hidratação
    await page.getByRole("link", { name: /Ver os pacotes/ }).click();
    await expect(page.locator("#pacotes details.st-collapse[data-anchor-open][open]").first()).toBeVisible({ timeout: 20_000 });
  });

  test("o formulário continua no mesmo lugar de uso: botão \"Descrever o problema\" leva a #solicitar e a escolha de categoria funciona", async ({ page }) => {
    await page.goto("/manutencao");
    await page.getByRole("link", { name: "Descrever o problema" }).first().click();
    await expect(page.locator("#solicitar")).toBeInViewport();
    await page.getByRole("button", { name: /Cores erradas/ }).first().click();
    await expect(page.getByRole("checkbox", { name: "Uma cor não funciona", exact: true })).toBeVisible();
  });

  test("Perguntas continuam sanfonas fechadas e a página fica bem mais curta que antes (antes: 13.200 px; agora menos de 10.000 px, com o formulário e a lista de passos inclusos)", async ({ page }) => {
    await page.goto("/manutencao");
    expect(await page.locator("section[aria-labelledby=faq-titulo] details[open]").count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(10000);
  });

  test("r264 B-1: endereço com % solto depois do # não derruba a página (formulário e título continuam)", async ({ page }) => {
    const erros: string[] = [];
    page.on("pageerror", (e) => erros.push(e.message));
    for (const h of ["#%", "#100%", "#%E0%A4%A"]) {
      await page.goto("/manutencao" + h);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("#solicitar")).toBeVisible();
      await expect(page.getByRole("button", { name: /Cores erradas/ }).first()).toBeVisible();
    }
    expect(erros.filter((m) => /URI malformed/.test(m))).toEqual([]);
  });

  test("r264 B-2: impresso, todos os blocos saem com o conteúdo, mesmo na largura da folha A4", async ({ page }) => {
    await page.goto("/manutencao");
    await page.waitForLoadState("networkidle");
    await page.emulateMedia({ media: "print" });
    const escondidos = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("details.st-collapse")].filter((d) => {
      const corpo = d.lastElementChild as HTMLElement; const r = corpo.getBoundingClientRect(); return r.width === 0 || r.height === 0; }).length);
    expect(escondidos).toBe(0);
    expect(await page.locator("details.st-collapse").count()).toBeGreaterThanOrEqual(11);
  });
});

test.describe("manutenção R-228 — computador", () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test("a mesma ordem, e tudo aberto: nenhum bloco recolhido escondendo texto, sem botão de abrir/fechar", async ({ page }) => {
    await page.goto("/manutencao");
    const found = await orderOf(page);
    const ys = found.map(([, v]) => v);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    // conteúdo visível sem tocar em nada (::details-content, ou o controlador nos navegadores antigos)
    await expect(page.getByText("Você conta e manda fotos").first()).toBeVisible();
    const closedHidden = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("details.st-collapse")].filter((d) => {
      const body = d.lastElementChild as HTMLElement; const r = body.getBoundingClientRect(); return r.width === 0 || r.height === 0; }).length);
    expect(closedHidden).toBe(0);
    // o resumo não é botão: clicar não fecha e sai do Tab
    const sum = page.locator("details.st-collapse > summary").first();
    await expect.poll(() => page.locator("details.st-collapse:not([open])").count(), { timeout: 20_000 }).toBe(0);   // r264 B-3: nenhum bloco aberto é anunciado como recolhido
    expect(await sum.getAttribute("tabindex")).toBe("-1");
    await sum.click({ force: true });
    await expect(page.getByText("Você conta e manda fotos").first()).toBeVisible();
    await noOverflow(page);
  });

  test("#solicitar, #pacotes e #trabalhos seguem como âncoras com margem para o cabeçalho", async ({ page }) => {
    await page.goto("/manutencao");
    for (const id of ["solicitar", "pacotes", "trabalhos"]) {
      if ((await page.locator(`#${id}`).count()) === 0) continue;                  // pacotes/trabalhos só existem com dados publicados
      expect(await page.locator(`#${id}`).evaluate((e) => parseFloat(getComputedStyle(e).scrollMarginTop))).toBeGreaterThanOrEqual(90);
    }
  });
});
