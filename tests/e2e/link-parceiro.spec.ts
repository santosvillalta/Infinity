import { expect, test, type Page } from "@playwright/test";

/**
 * Arq 51 / R-221 — link de parceiro com desconto automático (docs/03-funcionalidades/LINK_PARCEIRO.md). Dados: a própria migration
 * `20261220100000_partners` deixa a RGBTech criada (10%, 7 dias). Cria pedidos SÓ no banco de teste.
 * O que se prova pela tela: link → faixa → produto com o preço com desconto (o preço público e o JSON-LD NÃO mudam) → carrinho com a linha
 * verde e o selo → checkout → pedido com "Desconto parceiro RGBTech". Apelido que não existe → nada (sem faixa, sem cookie, sem erro).
 * Cookie forjado, pausado no meio, cupom digitado, R-146/R-149/R-181, pedido mínimo e e-mail único: tests/db/arq51-link-parceiro.test.ts.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const COOKIE = "infinity_parceiro";

async function jsonLdPrices(page: Page) {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  return blocks.join("\n").match(/"price":\s*"?[\d.]+"?/g) ?? [];
}

test.describe("Arq 51 — link de parceiro (computador)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("link → faixa → produto (preço público igual) → carrinho com desconto → checkout → pedido marcado", async ({ page, context }) => {
    await page.goto(PIXEL); await page.waitForLoadState("networkidle");
    const ldBefore = await jsonLdPrices(page);
    await expect(page.getByTestId("faixa-parceiro")).toHaveCount(0);

    await page.goto(`/parceiro/rgbtech?para=${encodeURIComponent(PIXEL)}`); await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(new RegExp(`${PIXEL}$`));
    const ck = (await context.cookies()).find((c) => c.name === COOKIE);
    expect(ck?.httpOnly).toBe(true);
    expect(ck?.sameSite).toBe("Lax");
    expect(ck?.value.startsWith("rgbtech.")).toBe(true);
    const faixa = page.getByTestId("faixa-parceiro");
    await expect(faixa).toContainText("Bem-vindo, cliente RGBTech!");
    await expect(faixa).toContainText("10% de desconto");
    expect(await faixa.evaluate((el) => getComputedStyle(el).position)).not.toBe("fixed");
    await expect(page.getByTestId("preco-parceiro")).toContainText(/Com seu desconto RGBTech: R\$\s.* no carrinho/);
    expect(await jsonLdPrices(page)).toEqual(ldBefore);                          // Merchant Center: preço público e JSON-LD iguais

    await page.getByRole("radio", { name: /^100 unidades/ }).check();
    await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
    await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
    await page.goto("/carrinho"); await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("linha-desconto").first()).toContainText("Desconto parceiro RGBTech (10%)");
    await expect(page.getByTestId("selo-economia").first()).toContainText(/Você economiza R\$/);
    await expect(page.getByTestId("aviso-parceiro").first()).toContainText("aplicado automaticamente");

    await page.goto("/checkout"); await page.waitForLoadState("networkidle");
    await page.getByLabel("Nome completo").fill("Cliente Parceiro"); await page.getByLabel("E-mail").fill("parceiro.e2e@exemplo.com"); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("CEP").fill("04567000");
    await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
    await page.getByLabel("Rua / avenida").fill("Rua de Teste"); await page.getByLabel("Número").fill("100");
    await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click();
    await expect(page.getByRole("heading", { name: "Revise seu pedido" })).toBeVisible();
    await expect(page.getByTestId("linha-desconto").filter({ visible: true }).first()).toContainText("Desconto parceiro RGBTech (10%)");
    await page.getByRole("button", { name: "Finalizar pedido" }).click();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expect(page.locator("dt", { hasText: "Desconto parceiro RGBTech" }).first()).toBeVisible();
  });

  test("?parceiro= em qualquer página leva ao mesmo desconto; apelido que não existe → nada, sem erro", async ({ page, context }) => {
    await page.goto("/?parceiro=naoexiste"); await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(/\/$/);
    expect((await context.cookies()).find((c) => c.name === COOKIE)).toBeUndefined();
    await expect(page.getByTestId("faixa-parceiro")).toHaveCount(0);

    await page.goto(`${PIXEL}?parceiro=rgbtech`); await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(new RegExp(`${PIXEL}$`));
    await expect(page.getByTestId("faixa-parceiro")).toBeVisible();
  });

  test("cookie adulterado → sem faixa e sem desconto", async ({ page, context }) => {
    await page.goto("/");
    await context.addCookies([{ name: COOKIE, value: `rgbtech.${Math.floor(Date.now() / 1000) + 3600}.${"x".repeat(32)}`, domain: new URL(page.url()).hostname, path: "/" }]);
    await page.goto(PIXEL); await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("faixa-parceiro")).toHaveCount(0);
    await expect(page.getByTestId("preco-parceiro")).toHaveCount(0);
  });
});

test.describe("dono, 20/12: vale o MAIOR desconto entre o cupom digitado e o do parceiro", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("cupom de 15% vence os 10% da RGBTech; cupom de 5% perde, a tela explica e o pedido sai com o desconto do parceiro", async ({ page }) => {
    const apply = async (code: string) => {
      const field = page.getByLabel("Código do cupom").first();
      if (!(await field.isVisible())) await page.getByText("Tenho um cupom de desconto").first().click();
      await field.fill(code); await page.getByRole("button", { name: "Aplicar" }).first().click();
    };
    await page.goto(`/parceiro/rgbtech?para=${encodeURIComponent(PIXEL)}`); await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: /^100 unidades/ }).check();
    await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
    await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();

    await page.goto("/carrinho"); await page.waitForLoadState("networkidle");
    await apply("E2E-MAIOR15");
    await expect(page.getByTestId("linha-desconto").first()).toContainText("Desconto (cupom E2E-MAIOR15)", { timeout: 30_000 });
    await expect(page.getByTestId("aviso-parceiro").first()).toContainText("Com o cupom E2E-MAIOR15 você economiza mais do que com o desconto RGBTech (10%)");
    await expect(page.getByTestId("faixa-parceiro")).toContainText("porque você economiza mais com ele");
    await page.goto(PIXEL); await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("preco-parceiro")).toHaveCount(0);                 // o carrinho não daria esse preço

    await page.goto("/carrinho"); await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Remover cupom/ }).first().click();
    await expect(page.getByTestId("linha-desconto").first()).toContainText("Desconto parceiro RGBTech (10%)", { timeout: 30_000 });
    await apply("E2E-MENOR5");
    await expect(page.getByText("O desconto RGBTech (10%) é maior que o do cupom E2E-MENOR5, então vale ele. Seu cupom não é gasto neste pedido.").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("linha-desconto").first()).toContainText("Desconto parceiro RGBTech (10%)");
    await page.goto(PIXEL); await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("preco-parceiro")).toBeVisible();                  // o cupom perdeu: o preço do parceiro continua

    await page.goto("/checkout"); await page.waitForLoadState("networkidle");
    await page.getByLabel("Nome completo").fill("Cliente Parceiro"); await page.getByLabel("E-mail").fill("parceiro.maior.e2e@exemplo.com"); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("CEP").fill("04567000");
    await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check({ timeout: 30_000 });
    await page.getByLabel("Rua / avenida").fill("Rua de Teste"); await page.getByLabel("Número").fill("100");
    await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click();
    await expect(page.getByTestId("linha-desconto").filter({ visible: true }).first()).toContainText("Desconto parceiro RGBTech (10%)", { timeout: 30_000 });
    await page.getByRole("button", { name: "Finalizar pedido" }).click();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expect(page.locator("dt", { hasText: "Desconto parceiro RGBTech" }).first()).toBeVisible();
  });
});

test.describe("Arq 51 — link de parceiro (celular)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a faixa fica acima do cabeçalho, no fluxo, recolhe pelo botão e não cria rolagem lateral", async ({ page }) => {
    await page.goto(`/parceiro/rgbtech?para=${encodeURIComponent(PIXEL)}`); await page.waitForLoadState("networkidle");
    const faixa = page.getByTestId("faixa-parceiro");
    await expect(faixa).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await faixa.getByRole("button", { name: /Recolher/ }).click();
    await expect(faixa).toContainText("Desconto RGBTech de 10% ativo");
    await faixa.getByRole("button", { name: /Mostrar/ }).click();
    await expect(faixa).toContainText("Bem-vindo, cliente RGBTech!");
  });

  test("r250 B-9: pelo teclado, recolher e mostrar mantêm o foco no botão, e o aria-controls sempre existe", async ({ page }) => {
    await page.goto(`/parceiro/rgbtech?para=${encodeURIComponent(PIXEL)}`); await page.waitForLoadState("networkidle");
    const btn = page.getByTestId("faixa-parceiro").getByRole("button");
    const controls = () => btn.evaluate((b) => !!document.getElementById(b.getAttribute("aria-controls") ?? ""));
    await btn.focus();
    await page.keyboard.press("Enter");
    await expect(btn).toHaveAttribute("aria-expanded", "false"); await expect(btn).toBeFocused(); expect(await controls()).toBe(true);
    await page.keyboard.press("Enter");
    await expect(btn).toHaveAttribute("aria-expanded", "true"); await expect(btn).toBeFocused(); expect(await controls()).toBe(true);
  });

  test("r250 B-2 e M-2: cupom de frete grátis → o produto não promete o preço do parceiro, o carrinho não promete, e na retirada (já grátis) vale o parceiro", async ({ page }) => {
    await page.goto(`/parceiro/rgbtech?para=${encodeURIComponent(PIXEL)}`); await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("preco-parceiro")).toBeVisible();
    await page.getByRole("radio", { name: /^100 unidades/ }).check();
    await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
    await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
    await page.goto("/carrinho"); await page.waitForLoadState("networkidle");
    await page.getByText("Tenho um cupom de desconto").first().click();
    await page.getByLabel("Código do cupom").first().fill("E2E-FRETEZERO");
    await page.getByRole("button", { name: "Aplicar" }).first().click();
    await expect(page.getByTestId("aviso-parceiro").first()).toContainText("o checkout compara o frete da entrega escolhida com o desconto RGBTech (10%)", { timeout: 30_000 });
    await expect(page.getByText(/economiza mais/)).toHaveCount(0);
    await expect(page.getByTestId("linha-desconto")).toHaveCount(0);
    await page.goto(PIXEL); await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("faixa-parceiro")).toContainText("o checkout mostra se vale ele ou o desconto RGBTech");
    await expect(page.getByTestId("preco-parceiro")).toHaveCount(0);

    await page.goto("/checkout"); await page.waitForLoadState("networkidle");
    await page.getByLabel("Nome completo").fill("Cliente Parceiro"); await page.getByLabel("E-mail").fill("parceiro.frete.e2e@exemplo.com"); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("CEP").fill("04567000");
    await page.getByRole("radio", { name: /Retirar na loja/ }).check({ timeout: 30_000 });
    await page.getByLabel("Rua / avenida").fill("Rua de Teste"); await page.getByLabel("Número").fill("100");
    await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Revisar pedido" }).click();
    await expect(page.getByTestId("linha-desconto").filter({ visible: true }).first()).toContainText("Desconto parceiro RGBTech (10%)", { timeout: 30_000 });
    await expect(page.getByTestId("cupom-valores").getByRole("alert")).toContainText("E2E-FRETEZERO é de frete grátis e não muda o frete desta entrega");
    await page.getByRole("button", { name: "Finalizar pedido" }).click();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expect(page.locator("dt", { hasText: "Desconto parceiro RGBTech" }).first()).toBeVisible();
  });
});
