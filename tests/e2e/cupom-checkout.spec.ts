import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Arq 49 — cupom também na tela de finalizar a compra (docs/03-funcionalidades/CUPOM_NO_CHECKOUT.md). Dados: prepare-db (pixel publicado,
 * frete de teste R$ 25,00 e o cupom de TESTE `E2E-CHECKOUT10`, 10%, sem limite por cliente). Cria pedidos SÓ no banco de teste.
 * O que se prova pela tela: aplicar no checkout → o total da revisão muda (recalculado no servidor) sem perder o que foi preenchido →
 * finalizar → o pedido nasce com ESSE total; cupom inválido com a frase do carrinho; remover volta ao total cheio; celular e teclado.
 * As corridas (aplicar × finalizar, cupom pausado entre revisão e pedido) estão em tests/db/arq49-cupom-checkout.test.ts.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const CODE = "E2E-CHECKOUT10";

async function add(page: Page) {
  await page.goto(PIXEL); await page.waitForLoadState("networkidle");   // clique só depois da hidratação
  await page.getByRole("radio", { name: /^100 unidades/ }).check();
  await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
  await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
}
async function toReview(page: Page, who: { name: string; email: string }) {
  await page.goto("/checkout"); await page.waitForLoadState("networkidle");
  await page.getByLabel("Nome completo").fill(who.name); await page.getByLabel("E-mail").fill(who.email); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("CEP").fill("04567000");
  await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
  await page.getByLabel("Rua / avenida").fill("Rua de Teste"); await page.getByLabel("Número").fill("100");
  await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
  await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await expect(page.getByRole("heading", { name: "Revise seu pedido" })).toBeVisible();
}
/** Total do quadro "Valores" da revisão (coluna principal), já calculado (sem o "Atualizando total"). */
async function reviewTotal(page: Page) {
  const dd = page.getByRole("heading", { name: "Valores" }).locator("xpath=..").locator("dt", { hasText: /^Total$/ }).locator("xpath=following-sibling::dd");
  await expect(dd).toHaveText(/R\$/, { timeout: 30_000 });
  return (await dd.textContent())!.trim();
}
const finalizeButton = (page: Page) => page.getByRole("button", { name: "Finalizar pedido" });
/** O "Remover" fica DENTRO da caixa "Cupom X aplicado" (na coluna estreita do resumo ele vazava antes do flex-wrap). */
async function removeInsidePill(box: Locator) {
  const pill = await box.getByRole("status").filter({ hasText: `Cupom ${CODE} aplicado` }).boundingBox();
  const btn = await box.getByRole("button", { name: "Remover cupom" }).boundingBox();
  expect(btn!.x + btn!.width).toBeLessThanOrEqual(pill!.x + pill!.width + 1);
  expect(btn!.y + btn!.height).toBeLessThanOrEqual(pill!.y + pill!.height + 1);
}
async function apply(box: Locator, code: string) {
  if (!(await box.getByLabel("Código do cupom").isVisible())) await box.getByText("Tenho um cupom de desconto").click();
  await box.getByLabel("Código do cupom").fill(code);
  await box.getByRole("button", { name: "Aplicar" }).click();
}

test.describe("Arq 49 — cupom no checkout (computador)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("inválido (frase do carrinho) → aplica → total da revisão muda, nada preenchido se perde → finaliza → pedido com o MESMO total", async ({ page }) => {
    await add(page);
    await toReview(page, { name: "Cliente Cupom", email: "cupom.checkout.e2e@exemplo.com" });
    const cheio = await reviewTotal(page);
    const resumo = page.locator("aside");                                       // coluna fixa do resumo

    await apply(resumo, "naoexiste");
    await expect(resumo.getByRole("alert").filter({ hasText: "Cupom inválido ou indisponível." })).toBeVisible({ timeout: 30_000 });
    expect(await reviewTotal(page)).toBe(cheio);                               // erro não muda valor nenhum

    await apply(resumo, CODE.toLowerCase());
    await expect(resumo.getByText(`Cupom ${CODE} aplicado`)).toBeVisible({ timeout: 30_000 });
    await removeInsidePill(resumo);
    await expect(page.getByText(`Desconto (cupom ${CODE})`).filter({ visible: true })).toHaveCount(2, { timeout: 30_000 });   // resumo + Valores
    await expect(finalizeButton(page)).toBeEnabled({ timeout: 30_000 });
    const comCupom = await reviewTotal(page);
    expect(comCupom).not.toBe(cheio);
    // o que o cliente preencheu continua: etapa, endereço, entrega e contato
    await expect(page.getByRole("heading", { name: "Revise seu pedido" })).toBeVisible();
    await expect(page.getByText(/Rua de Teste, 100/)).toBeVisible();
    await expect(page.getByText(/Envio padrão \(teste\)/).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/cupom\.checkout\.e2e@exemplo\.com/)).toBeVisible();

    await finalizeButton(page).click();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 30_000 });
    const total = page.locator("dt", { hasText: /^Total$/ }).locator("xpath=following-sibling::dd").first();
    await expect(total).toHaveText(comCupom);                                  // o pedido (e o pagamento) usam o total que foi revisado
  });

  test("aplicado na etapa 1 (sem entrega ainda) o resumo já mostra o desconto; remover na revisão volta ao total cheio e o pedido sai sem desconto", async ({ page }) => {
    await add(page);
    await page.goto("/checkout"); await page.waitForLoadState("networkidle");
    const resumo = page.locator("aside");
    await apply(resumo, CODE);                                                   // etapa 1: sem revisão, os valores vêm da página recarregada pelo servidor
    await expect(resumo.getByText(`Cupom ${CODE} aplicado`)).toBeVisible({ timeout: 30_000 });
    await expect(resumo.getByText(`Desconto (cupom ${CODE})`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Seus dados" })).toBeVisible();   // continua na etapa 1
    await toReview(page, { name: "Cliente Remove", email: "cupom.remove.e2e@exemplo.com" });
    await expect(resumo.getByText(`Cupom ${CODE} aplicado`)).toBeVisible();         // o cupom ficou no carrinho
    await expect(finalizeButton(page)).toBeEnabled({ timeout: 30_000 });
    const comCupom = await reviewTotal(page);
    await resumo.getByRole("button", { name: "Remover cupom" }).click();
    await expect(resumo.getByText("Tenho um cupom de desconto")).toBeVisible({ timeout: 30_000 });
    await expect(finalizeButton(page)).toBeEnabled({ timeout: 30_000 });
    const cheio = await reviewTotal(page);
    expect(cheio).not.toBe(comCupom);
    await expect(page.getByText(/Desconto \(cupom/)).toHaveCount(0);
    await finalizeButton(page).click();
    await page.waitForURL(/\/pedido\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expect(page.locator("dt", { hasText: /^Total$/ }).locator("xpath=following-sibling::dd").first()).toHaveText(cheio);
  });
});

test.describe("Arq 49 — cupom no checkout (celular, só teclado)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("nos Valores da revisão, colado ao Finalizar: abre e aplica pelo teclado; total muda; 390 px sem rolagem lateral", async ({ page }) => {
    await add(page);
    await toReview(page, { name: "Cliente Celular", email: "cupom.celular.e2e@exemplo.com" });
    const cheio = await reviewTotal(page);
    const box = page.getByTestId("cupom-valores");
    await expect(box.getByText("Tenho um cupom de desconto")).toBeVisible();
    // teclado: foco no "Tenho um cupom", Enter abre; digita e Enter envia (nada depende de hover)
    await box.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(box.getByLabel("Código do cupom")).toBeVisible();
    await box.getByLabel("Código do cupom").focus();
    await page.keyboard.type(CODE);
    await page.keyboard.press("Enter");
    await expect(box.getByText(`Cupom ${CODE} aplicado`)).toBeVisible({ timeout: 30_000 });
    await removeInsidePill(box);
    await expect(finalizeButton(page)).toBeEnabled({ timeout: 30_000 });
    expect(await reviewTotal(page)).not.toBe(cheio);
    // o resumo recolhível do topo mostra o mesmo cupom e o mesmo total
    await expect(page.locator("details summary").filter({ hasText: "Resumo do pedido" })).toContainText(await reviewTotal(page));
    expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
  });
});
