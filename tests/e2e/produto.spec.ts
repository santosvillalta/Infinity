import { expect, test, type Page } from "@playwright/test";

/** Etapa 24A.3B — página de produto. Rascunho/inexistente valem em qualquer banco; a página de exemplo só
 *  existe em `next dev` (no build de E2E responde 404 e esses testes são pulados). */
const DEMO = "/p/exemplo/pixel-p39";
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
async function openDemo(page: Page) {
  const r = await page.goto(DEMO);
  test.skip(r?.status() === 404, "página de exemplo só existe em desenvolvimento");
}

test("produto em rascunho e inexistente não abrem (404, sem indexação)", async ({ page }) => {
  // rascunho no seed que NENHUM spec/fixture publica (o PCB-P39 é publicado pelo fluxos-criticos 23B no mesmo lote)
  expect((await page.goto("/p/circuito-integrado-pendente"))?.status()).toBe(404);
  expect((await page.goto("/p/nao-existe-mesmo"))?.status()).toBe(404);
});

test.describe("página de produto — desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("packs por rádio, quantidade no passo, CEP validado; exemplo não compra", async ({ page }) => {
    await openDemo(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pixel P3.9 Indoor");
    await expect(page.getByRole("radiogroup", { name: "Escolha o pack" }).getByRole("radio")).toHaveCount(5);   // 100/200/500/1.000/10.000
    // disponibilidade por pack (exemplo com estoque que cobre 500, não 1.000) — troca de pack atualiza o estado
    await expect(page.getByText("Disponível (exemplo)")).toBeVisible();
    await page.getByRole("radio", { name: /^500 unidades/ }).check();
    await expect(page.getByText("Disponível (exemplo)")).toBeVisible();
    await expect(page.getByLabel("Quantidade de pacotes")).toHaveValue("1");
    await expect(page.getByText("pacote", { exact: true })).toBeVisible();                   // 1 pacote
    await expect(page.getByText(/Total:\s*500 unidades/)).toBeVisible();
    await page.getByRole("button", { name: "Aumentar" }).click();
    await expect(page.getByText("pacotes", { exact: true })).toBeVisible();                  // 2 pacotes
    await expect(page.getByText(/Total:\s*1\.000 unidades/)).toBeVisible();
    const mil = page.getByRole("radio", { name: /^1\.000 unidades/ });
    await mil.check();
    await expect(mil).toBeChecked();
    await expect(page.getByText("Indisponível no momento (exemplo)")).toBeVisible();        // pack maior que o estoque
    await expect(page.getByRole("button", { name: "Diminuir" })).toBeDisabled();           // troca de pack volta ao mínimo
    await page.getByRole("button", { name: "Aumentar" }).click();
    await expect(page.getByLabel("Quantidade")).toHaveValue("2");
    await expect(page.getByText(/Total:\s*2\.000 unidades/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Compatibilidade e aplicação" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Especificações técnicas" })).toBeVisible();
    await page.getByLabel("Quantidade").fill("0"); await page.getByLabel("Quantidade").blur();
    await expect(page.getByLabel("Quantidade")).toHaveValue("1");                           // volta ao mínimo
    await page.getByText("para o seu CEP").click();                                    // PR B (Arq 23): frete recolhido na caixa de compra
    await page.getByLabel("CEP de entrega").fill("123");
    await page.getByRole("button", { name: "Calcular" }).click();
    await expect(page.getByText("Informe um CEP com 8 dígitos.")).toBeVisible();
    await expect(page.getByLabel("CEP de entrega")).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel("CEP de entrega").fill("01310100");
    await expect(page.getByLabel("CEP de entrega")).toHaveValue("01310-100");
    await page.getByRole("button", { name: "Calcular" }).click();
    await expect(page.getByText(/Página de exemplo: o frete não é calculado/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Compra desativada no exemplo" })).toBeDisabled();
    await expect(page.getByRole("heading", { name: "Não sabe se essa peça serve no seu painel?" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Pedir orçamento" })).toBeVisible();   // compra indisponível: estado proposital (um caminho só — revisão do #141)
    await noOverflow(page);
  });

  test("teclado: setas trocam a embalagem", async ({ page }) => {
    await openDemo(page);
    await page.getByRole("radio", { name: /^100 unidades/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: /^200 unidades/ })).toBeChecked();   // próximo pack na ordem
  });

  test("Arq 23: atalhos abaixo da foto apontam para seções que existem; compra ao lado da foto", async ({ page }) => {
    await openDemo(page);
    const nav = page.getByRole("navigation", { name: "Nesta página" });
    await expect(nav).toBeVisible();
    // a página de exemplo não tem avaliações nem perguntas: os atalhos delas não aparecem (nunca atalho sem alvo)
    await expect(nav.getByRole("link", { name: /Avaliações|Perguntas/ })).toHaveCount(0);
    const hrefs = await nav.getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(hrefs).toEqual(expect.arrayContaining(["#compatibilidade", "#especificacoes"]));
    for (const h of hrefs) expect(await page.locator(h!).count(), `alvo ${h}`).toBe(1);
    await nav.getByRole("link", { name: "Especificações" }).click();
    await expect(page.getByRole("heading", { name: "Especificações técnicas" })).toBeInViewport();
    // computador (1280): coluna de compra na metade direita, com o nome no alto
    const nome = await page.getByRole("heading", { level: 1 }).boundingBox();
    expect(nome!.x).toBeGreaterThan(640);
    await noOverflow(page);
  });
});

test.describe("página de produto — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("sem overflow; compra, frete e ajuda acessíveis; sem barra fixa quando não há compra", async ({ page }) => {
    await openDemo(page);
    await noOverflow(page);
    await page.getByRole("radio", { name: /^500 unidades/ }).check();
    await expect(page.getByRole("radio", { name: /^500 unidades/ })).toBeChecked();
    await page.mouse.wheel(0, 1400);
    await expect(page.getByRole("button", { name: "Adicionar", exact: true })).toHaveCount(0);   // barra fixa só com compra possível
    await expect(page.getByRole("heading", { name: "Especificações técnicas" })).toBeVisible();
  });

  test("Arq 23: ordem do celular é foto → nome → preço/compra → atalhos e seções", async ({ page }) => {
    await openDemo(page);
    const y = async (l: ReturnType<Page["locator"]>) => (await l.first().boundingBox())!.y;
    const nome = await y(page.getByRole("heading", { level: 1 }));
    const pack = await y(page.getByRole("radiogroup", { name: "Escolha o pack" }));
    const atalhos = await y(page.getByRole("navigation", { name: "Nesta página" }));
    expect(nome).toBeGreaterThan(200);          // a foto vem antes do nome
    expect(pack).toBeGreaterThan(nome);
    expect(atalhos).toBeGreaterThan(pack);
    await noOverflow(page);
  });
});
