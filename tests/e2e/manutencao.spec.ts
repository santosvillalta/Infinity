import { expect, test, type Locator, type Page } from "@playwright/test";

/** Etapa 24A.4 — manutenção guiada. O envio é INTERCEPTADO (sem gravar no banco em uso); o envio real é
 *  coberto em tests/db/maintenance.test.ts. */
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
const mockSubmit = (page: Page, body: Record<string, unknown>, status = 200) =>
  page.route("**/api/manutencao", (r) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }));
async function fillContact(page: Page) {
  await page.getByLabel("Nome").fill("Cliente E2E"); await page.getByLabel("WhatsApp / telefone").fill("(11) 90000-0000"); await page.getByLabel("E-mail").fill("e2e@exemplo.com");
}

test.describe("manutenção — desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("A) cliente leigo: categoria → sintomas (vários) → remover → voltar/avançar mantém tudo → revisão → enviado", async ({ page }) => {
    await page.goto("/manutencao");
    await expect(page.getByRole("heading", { level: 1, name: "Manutenção e conserto de painéis de LED" })).toBeVisible();
    await page.getByRole("button", { name: /Parte apagada ou sem imagem/ }).click();
    await page.getByRole("checkbox", { name: "Parte do painel apagada", exact: true }).check();
    await page.getByRole("button", { name: /Imagem piscando ou instável/ }).click();
    await page.getByRole("checkbox", { name: "Imagem piscando", exact: true }).check();
    await page.getByRole("button", { name: /Água, chuva ou umidade/ }).click();
    await page.getByRole("checkbox", { name: "Problema depois de chuva", exact: true }).check();
    await expect(page.getByRole("button", { name: /^Remover / })).toHaveCount(3);
    await page.getByRole("button", { name: "Remover Problema depois de chuva" }).click();
    await expect(page.getByRole("button", { name: /^Remover / })).toHaveCount(2);
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await page.getByLabel(/^Pitch/).fill("P3.9");
    await page.getByRole("button", { name: "Voltar" }).click();                                   // volta: seleção mantida
    await expect(page.getByRole("button", { name: /^Remover / })).toHaveCount(2);
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await expect(page.getByLabel(/^Pitch/)).toHaveValue("P3.9");                                   // avança: painel mantido
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await page.getByRole("button", { name: "Continuar sem fotos" }).click();
    await page.getByRole("button", { name: "Solicitar avaliação" }).click();                       // contato vazio: erros no campo
    await expect(page.getByText("Informe seu nome.")).toBeVisible();
    await expect(page.getByLabel("Nome")).toHaveAttribute("aria-invalid", "true");
    await fillContact(page);
    const review = page.getByRole("heading", { name: "Confira antes de enviar" }).locator("..");  // revisão (o resumo lateral repete)
    await expect(review.getByText("Parte do painel apagada")).toBeVisible();
    await expect(review.getByText("Pitch: P3.9")).toBeVisible();
    await expect(review.getByText("Nenhuma foto")).toBeVisible();
    await mockSubmit(page, { ok: true, quoteNumber: "123" });
    await page.getByRole("button", { name: "Solicitar avaliação" }).click();
    await expect(page.getByRole("heading", { name: "Recebemos sua solicitação." })).toBeVisible();
    await expect(page.getByText("#123")).toBeVisible();
    await noOverflow(page);
  });

  test("B) cliente técnico: palpite de peça é opcional e secundário, sem afirmar causa", async ({ page }) => {
    await page.goto("/manutencao");
    await page.getByRole("button", { name: /Tenho um palpite da peça/ }).click();
    for (const n of ["Acho que é CI", "Acho que é a fonte", "Acho que é a receiver card"]) await page.getByRole("checkbox", { name: n, exact: true }).check();
    await expect(page.getByText("A causa real só é definida na avaliação técnica.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remover / })).toHaveCount(3);
  });

  test("C) não sei o problema: um toque basta; erro do servidor volta à etapa certa sem perder dados", async ({ page }) => {
    await page.goto("/manutencao");
    await page.getByRole("button", { name: "Continuar", exact: true }).click();                  // nada marcado
    await expect(page.getByRole("alert").filter({ hasText: "Não sei identificar" })).toBeVisible();   // (o Next tem outro role=alert)
    await page.getByRole("button", { name: "Não sei identificar o problema" }).click();
    await expect(page.getByRole("button", { name: "Não sei identificar o problema", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await page.getByRole("button", { name: "Pular esta etapa" }).click();
    await page.getByRole("button", { name: "Continuar sem fotos" }).click();
    await fillContact(page);
    await mockSubmit(page, { error: "Envie no máximo 6 fotos.", field: "photos" }, 400);
    await page.getByRole("button", { name: "Solicitar avaliação" }).click();
    await expect(page.getByRole("heading", { name: "Fotos do problema" })).toBeVisible();        // levado à etapa das fotos
    await expect(page.getByRole("alert").filter({ hasText: "no máximo 6 fotos" })).toBeVisible();
    await page.getByRole("button", { name: /Continuar/ }).click();
    await expect(page.getByLabel("Nome")).toHaveValue("Cliente E2E");                             // contato preservado
  });

  test("foto inválida é recusada no navegador; vídeo não é oferecido como função falsa", async ({ page }) => {
    await page.goto("/manutencao");
    await page.getByRole("button", { name: "Não sei identificar o problema" }).click();
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await page.getByRole("button", { name: "Pular esta etapa" }).click();
    await page.locator("#fotos").setInputFiles({ name: "painel.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg></svg>") });
    await expect(page.getByRole("alert").filter({ hasText: "Formato não aceito" })).toBeVisible();
    await expect(page.getByText(/Envio de vídeo pelo site ainda não está disponível/)).toBeVisible();
  });
});

test.describe("manutenção — celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("cartões tocáveis, seleção e fluxo sem overflow", async ({ page }) => {
    await page.goto("/manutencao");
    await noOverflow(page);
    await page.getByRole("button", { name: /Cores erradas/ }).first().click();
    await page.getByRole("checkbox", { name: "Uma cor não funciona", exact: true }).check();
    const box = await page.getByRole("button", { name: /Cores erradas/ }).first().boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sobre o seu painel" })).toBeVisible();
    await noOverflow(page);
  });
});

/**
 * Bug da demonstração (PC, Chrome, tela larga): na etapa 4 o dono clicava "Solicitar avaliação", a página "dava uma
 * atualizada" e nada acontecia. O erro existia, mas aparecia LÁ EM CIMA — ao lado do campo de contato ou no aviso do topo
 * do formulário — fora da tela de quem estava no botão. Agora: o foco (e a rolagem) vai ao primeiro campo inválido; um
 * erro do servidor aparece e recebe o foco JUNTO DO BOTÃO; e um aviso curto fica ao lado do botão.
 */
for (const [nome, uso] of [
  ["tela larga", { viewport: { width: 1920, height: 1080 } }],
  ["celular", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
] as const) {
  test.describe(`manutenção — erro ao enviar fica à vista (${nome})`, () => {
    test.use(uso);
    const enviar = (page: Page) => page.getByRole("button", { name: "Solicitar avaliação" });
    async function ateContato(page: Page) {
      await page.goto("/manutencao");
      await page.getByRole("button", { name: "Não sei identificar o problema" }).click();
      await page.getByRole("button", { name: "Continuar", exact: true }).click();
      await page.getByRole("button", { name: "Pular esta etapa" }).click();
      await page.getByRole("button", { name: "Continuar sem fotos" }).click();
      await expect(page.getByRole("heading", { name: "Seus dados para contato" })).toBeVisible();
    }
    /** o aviso fica logo acima do botão de enviar (0 a 120 px entre o fim do aviso e o botão). As duas posições são lidas no
     *  MESMO quadro: a rolagem suave até o aviso pode estar em curso, e a diferença entre elas não depende dela. */
    async function pertoDoBotao(page: Page, aviso: Locator) {
      const gap = await aviso.evaluate((el) => {
        const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Solicitar avaliação"))!;
        return btn.getBoundingClientRect().top - el.getBoundingClientRect().bottom;
      });
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(120);
    }

    test("telefone sem DDD: o foco vai ao campo com erro e o botão ganha o aviso 'Confira os campos destacados acima.'", async ({ page }) => {
      await ateContato(page);
      await mockSubmit(page, { error: "não deveria enviar com o contato inválido" }, 500);
      await page.getByLabel("Nome").fill("Cliente E2E");
      await page.getByLabel("E-mail").fill("e2e@exemplo.com");
      await page.getByLabel("WhatsApp / telefone").fill("1234");
      await enviar(page).scrollIntoViewIfNeeded();
      await enviar(page).click();
      const telefone = page.getByLabel("WhatsApp / telefone");
      await expect(telefone).toHaveAttribute("aria-invalid", "true");
      await expect(telefone).toBeFocused();
      await expect(telefone).toBeInViewport();
      const aviso = page.getByText("Confira os campos destacados acima.");
      await expect(aviso).toBeVisible();
      await pertoDoBotao(page, aviso);
      // corrigido o campo, o aviso some
      await telefone.fill("(11) 90000-0000");
      await expect(aviso).toHaveCount(0);
    });

    test("etapa 1 sem nada marcado: 'Continuar' leva até o aviso (no topo da etapa), com foco", async ({ page }) => {
      await page.goto("/manutencao");
      const continuar = page.getByRole("button", { name: "Continuar", exact: true });
      await continuar.scrollIntoViewIfNeeded();
      await continuar.click();
      const alerta = page.getByRole("alert").filter({ hasText: "Não sei identificar" });
      await expect(alerta).toBeFocused();
      await expect(alerta).toBeInViewport();
    });

    test("erro do servidor na etapa de contato: o aviso aparece junto do botão, com foco, e o botão continua à vista", async ({ page }) => {
      await ateContato(page);
      await fillContact(page);
      await mockSubmit(page, { error: "Origem não permitida." }, 403);
      await enviar(page).scrollIntoViewIfNeeded();
      await enviar(page).click();
      const alerta = page.getByRole("alert").filter({ hasText: "Origem não permitida." });   // (o Next tem outro role=alert)
      await expect(alerta).toBeFocused();
      await expect(alerta).toBeInViewport();
      await expect(enviar(page)).toBeInViewport();
      await pertoDoBotao(page, alerta);
      await expect(page.getByLabel("Nome")).toHaveValue("Cliente E2E");                        // nada se perde
    });
  });
}
