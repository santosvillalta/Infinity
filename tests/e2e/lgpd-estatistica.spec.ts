/**
 * LGPD parte 1 (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §12) — navegador LIMPO (sem o cookie `infinity_stats=seen` que os outros
 * testes recebem): a faixa discreta aparece na 1ª visita, "Recusar estatística" e "Entendi" a escondem e a escolha é lembrada, a página de
 * privacidade mostra a escolha e deixa mudá-la, e o canal "Privacidade" está lá. Celular e computador.
 */
import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const faixa = (page: import("@playwright/test").Page) => page.getByRole("region", { name: /estatística/i });

test.describe("aviso discreto de estatística", () => {
  test("1ª visita mostra a faixa; 'Recusar estatística' a esconde, a escolha é lembrada e a página de privacidade deixa mudar", async ({ page }) => {
    await page.goto("/");
    await expect(faixa(page)).toBeVisible();
    await expect(faixa(page).getByRole("link", { name: /Política de privacidade/i })).toBeVisible();
    await faixa(page).getByRole("button", { name: "Recusar estatística" }).click();
    await expect(faixa(page)).toBeHidden();
    await page.reload();
    await expect(faixa(page)).toBeHidden();                                         // lembrou (cookie de 1 ano)
    await page.goto("/institucional/privacidade");
    await expect(page.getByTestId("estatistica-escolha")).toContainText("recusada");
    await page.getByRole("button", { name: "Permitir estatística de novo" }).click();
    await expect(page.getByTestId("estatistica-escolha")).toContainText("permitida");
    await page.goto("/");
    await expect(faixa(page)).toBeHidden();                                         // já escolheu: não pergunta de novo
  });

  test("'Entendi' esconde a faixa sem recusar; o canal 'Privacidade' aparece na página de privacidade", async ({ page }) => {
    await page.goto("/");
    await faixa(page).getByRole("button", { name: "Entendi" }).click();
    await expect(faixa(page)).toBeHidden();
    await page.goto("/institucional/privacidade");
    await expect(page.getByTestId("estatistica-escolha")).toContainText("permitida");
    const canal = page.getByTestId("canal-privacidade");
    await expect(canal).toContainText("Privacidade");
    const mail = canal.getByRole("link", { name: /@/ });
    if (await mail.count()) await expect(mail.first()).toHaveAttribute("href", /^mailto:[^?]+\?subject=Privacidade$/);
    else await expect(canal).toContainText("em configuração");                      // e-mail de Empresa ainda não preenchido
  });

  test("celular: a faixa cabe na tela, fica colada no rodapé, não cobre o botão de WhatsApp e os botões têm 44 px; teclado chega aos dois botões", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto("/");
    const f = faixa(page);
    await expect(f).toBeVisible();
    const box = (await f.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    for (const nome of ["Recusar estatística", "Entendi"]) {
      const b = (await f.getByRole("button", { name: nome }).boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(43.5);
    }
    const zap = page.locator("a.st-wa");
    if (await zap.count()) {
      const z = (await zap.boundingBox())!;
      expect(z.y + z.height).toBeLessThanOrEqual(box.y + 0.5);                      // lote L1: o WhatsApp fica acima da faixa (nenhum cobre o outro)
    }
    expect(box.y + box.height).toBeGreaterThanOrEqual(700 - 0.5);                   // lote L1: a faixa fica colada no rodapé da tela
    await f.getByRole("button", { name: "Recusar estatística" }).focus();
    await page.keyboard.press("Tab");
    await expect(f.getByRole("button", { name: "Entendi" })).toBeFocused();
  });
});

test.describe("sem JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("'Recusar estatística' funciona como formulário comum: a página que volta do envio já não mostra a faixa e a escolha fica gravada", async ({ page }) => {
    await page.goto("/");
    await expect(faixa(page)).toBeVisible();
    await faixa(page).getByRole("button", { name: "Recusar estatística" }).click();
    await page.waitForLoadState("load");
    await expect(faixa(page)).toBeHidden();
    await page.goto("/institucional/privacidade");
    await expect(page.getByTestId("estatistica-escolha")).toContainText("recusada");
  });
});

test.describe("celular, página de produto (com a barra fixa de compra)", () => {
  test("a faixa fica acima da barra de compra e abaixo do botão de WhatsApp (não cobre nenhum dos dois)", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto("/c");
    // rede lenta na ida ao produto: sem esperar a página, a faixa seria medida ainda no catálogo (corrida que o CI do #159 pegou)
    await page.route((u) => u.pathname.startsWith("/p/") && u.searchParams.has("_rsc"), async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    await page.locator('a[href^="/p/"]').first().click();
    // a navegação é do lado do cliente (o "load" já passou): espera a página do produto, e não só a faixa, que vem do layout
    await page.waitForURL(/\/p\//);
    await expect(page.locator("h1").first()).toBeVisible();
    const barra = page.locator(".st-buybar");
    // a barra nasce DEPOIS que a página mede o bloco de compra (IntersectionObserver). Com o bloco abaixo da tela, ela tem de
    // aparecer: espera por ela antes de medir a faixa (CI do #159: a faixa era medida antes de a barra existir — corrida do teste)
    const blocoAbaixo = await page.locator("#form-carrinho").evaluateAll((els) => {
      const bloco = els[0]?.closest(".grid.gap-3"); return !!bloco && bloco.getBoundingClientRect().top >= window.innerHeight; });
    if (blocoAbaixo) await expect(barra.first()).toBeVisible();
    const f = faixa(page);
    await expect(f).toBeVisible();
    const fb = (await f.boundingBox())!;
    if (await barra.count() && await barra.first().isVisible()) {
      const b = (await barra.first().boundingBox())!;
      expect(fb.y + fb.height).toBeLessThanOrEqual(b.y + 0.5);                      // acima da barra de compra
      const zap = page.locator("a.st-wa");
      if (await zap.count()) { const z = (await zap.boundingBox())!; expect(z.y + z.height).toBeLessThanOrEqual(fb.y + 0.5); }   // lote L1: o WhatsApp sobe acima da faixa
    }
    await expect(f.getByRole("button", { name: "Entendi" })).toBeVisible();
  });
});

/**
 * r242 M2 (docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md): o balão de compra em quantidade nunca fica por baixo da faixa de estatística/cookies
 * nem cobre o botão do WhatsApp; entre 640 e 800 px ele some enquanto a faixa está aberta; na página do produto não aparece (celular desde o #242; qualquer tela desde o Arq 48 — spec balao-whatsapp-produto).
 * Só vale com o WhatsApp da loja configurado (sem número não existe botão nem balão): sem ele o teste se dispensa.
 */
test.describe("balão de compra em quantidade × faixa de estatística", () => {
  const nota = (page: import("@playwright/test").Page) => page.getByTestId("balao-quantidade");
  type Box = { x: number; y: number; width: number; height: number };
  const cruza = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  for (const largura of [375, 700, 1440]) {
    test(`${largura} px, com a faixa aberta: o balão não cruza a faixa nem o botão`, async ({ page }) => {
      await page.setViewportSize({ width: largura, height: 800 });
      await page.goto("/");
      test.skip(!(await page.locator("a.st-wa").count()), "WhatsApp da loja não configurado neste banco: não há botão nem balão");
      const f = faixa(page); await expect(f).toBeVisible();
      if (largura === 700) { await expect(nota(page)).toBeHidden(); return; }       // 640–800 px: some enquanto a faixa está aberta
      await expect(nota(page)).toBeVisible({ timeout: 8000 });                      // sai do ícone alguns segundos depois de a página abrir
      const nb = (await nota(page).boundingBox())!;
      expect(cruza(nb, (await f.boundingBox())!)).toBe(false);
      expect(cruza(nb, (await page.locator("a.st-wa").boundingBox())!)).toBe(false);
    });
  }

  test("celular, página do produto: o balão não aparece (o cartão de quantidade está colado no botão de comprar; a barra fixa fica livre)", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto("/c");
    test.skip(!(await page.locator("a.st-wa").count()), "WhatsApp da loja não configurado neste banco");
    await page.locator('a[href^="/p/"]').first().click();
    await page.waitForURL(/\/p\//);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(nota(page)).toBeHidden();
  });
});
