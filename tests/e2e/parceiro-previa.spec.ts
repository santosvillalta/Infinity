import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { recordFormSent } from "./helpers/form-sent";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * Arq 49 (LINK_PARCEIRO.md §19): prévia ao vivo do editor do parceiro. Nada é gravado: o teste confere que NENHUM envio sai do navegador e que a página
 * recarregada volta ao que estava salvo. Logo gerada aqui (não a de um parceiro real).
 */
async function openPartner(page: Page) {
  await staffLogin(page, E2E_STAFF.admin);
  await page.goto("/admin/parceiros"); await page.getByRole("link", { name: /RGBTech/ }).first().click();
  await page.waitForURL(/\/admin\/parceiros\/[0-9a-f-]{36}/); await page.waitForLoadState("networkidle");
}
const shop = (page: Page) => page.getByTestId("previa-parceiro").frameLocator("iframe");
const png = () => sharp({ create: { width: 300, height: 200, channels: 3, background: "#d01050" } }).png().toBuffer();

test("computador: nome, desconto, cor, tema, tela e logo aparecem na hora, e nada é gravado", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 768 }); await openPartner(page);
  const csp: string[] = []; page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text()); });
  const writes: string[] = []; page.on("request", (r) => { if (r.method() !== "GET" && /parceiros/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  const panel = page.getByTestId("previa-parceiro"); const view = shop(page);
  await expect(view.getByTestId("preco-parceria").first()).toContainText("90,00");

  await page.getByLabel("Nome do parceiro").fill("Nome Novo"); await page.getByLabel("Desconto (%)").fill("15");
  await expect(view.getByTestId("faixa-parceiro")).toContainText("Nome Novo"); await expect(view.getByTestId("faixa-parceiro")).toContainText("15%");
  await expect(view.getByTestId("preco-parceria").first()).toContainText("85,00");
  await page.getByLabel("Desconto (%)").fill("");
  await expect(panel).toContainText("A prévia usa 15%");
  await page.getByLabel("Desconto (%)").fill("15");

  // a prévia continua à vista enquanto ele escolhe a cor, e cada cor aparece na hora
  await page.getByLabel("Outra cor (escolher)").check(); await page.getByLabel("Cor do fundo", { exact: true }).fill("#0f3d8a");
  await expect(view.getByTestId("faixa-parceiro")).toHaveCSS("background-color", "rgb(15, 61, 138)");
  await expect(view.getByTestId("faixa-parceiro")).toBeInViewport();
  await page.getByLabel("Cor da loja", { exact: false }).check();

  // tema da prévia, independente do aparelho
  const surface = () => view.locator(".store").evaluate((e) => getComputedStyle(e).backgroundColor);
  await panel.getByRole("button", { name: "Claro", exact: true }).click(); await expect.poll(surface).toBe("rgb(246, 246, 243)");
  await panel.getByRole("button", { name: "Escuro", exact: true }).click(); await expect.poll(surface).toBe("rgb(15, 16, 19)");

  // o mesmo valor em todas as telas, nos dois tamanhos
  await panel.getByRole("button", { name: "Produto", exact: true }).click(); await expect(view.getByTestId("preco-parceiro")).toContainText("Você economiza");
  await expect(view.getByTestId("preco-parceria")).toContainText("85,00");
  await panel.getByRole("button", { name: "Carrinho", exact: true }).click();
  await expect(view.getByTestId("linha-desconto")).toContainText("Desconto parceiro Nome Novo (15%)"); await expect(view.getByTestId("linha-desconto")).toContainText("52,49");
  await expect(view.getByText("297,41")).toBeVisible();
  await panel.getByRole("button", { name: "Computador", exact: true }).click();
  expect(await view.locator("html").evaluate((e) => e.ownerDocument.defaultView!.innerWidth)).toBe(1100);

  // a logo escolhida aparece ANTES do envio; SVG não
  await page.getByLabel(/^(Enviar|Trocar) a logo/).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await png() });
  const img = view.getByTestId("faixa-parceiro").getByTestId("logo-parceiro").locator("img");
  await expect(img).toHaveAttribute("src", /^blob:/); await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(300);
  await expect(panel.getByTestId("previa-logo-pendente")).toBeVisible();
  await page.getByLabel(/^(Enviar|Trocar) a logo/).setInputFiles({ name: "l.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg onload='alert(1)'/>") });
  await expect(panel.getByTestId("previa-logo-pendente")).toHaveCount(0); await expect(view.locator('img[src^="blob:"]')).toHaveCount(0);

  // arquivo que só tem o nome de imagem, e logo grande demais: a prévia não diz que usa (r253 N-2, N-3)
  await page.getByLabel(/^(Enviar|Trocar) a logo/).setInputFiles({ name: "falsa.png", mimeType: "image/png", buffer: Buffer.from("isto não é imagem") });
  await expect(page.getByText("Não foi possível abrir esta imagem", { exact: false })).toBeVisible(); await expect(panel.getByTestId("previa-logo-pendente")).toHaveCount(0);
  await page.getByLabel(/^(Enviar|Trocar) a logo/).setInputFiles({ name: "grande.png", mimeType: "image/png", buffer: await sharp({ create: { width: 4001, height: 10, channels: 3, background: "#d01050" } }).png().toBuffer() });
  await expect(page.getByText("até 4.000 pixels de lado", { exact: false })).toBeVisible(); await expect(panel.getByTestId("previa-logo-pendente")).toHaveCount(0);

  expect(writes).toEqual([]); expect(csp).toEqual([]);
  await page.reload(); await expect(page.getByLabel("Nome do parceiro")).toHaveValue("RGBTech"); await expect(page.getByLabel("Desconto (%)")).toHaveValue("10");
});

test("celular: abre por cima, fecha com Esc e não perde o que foi digitado", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await openPartner(page);
  await expect(page.getByTestId("previa-parceiro")).toBeHidden();
  await page.getByLabel("Nome do parceiro").fill("Digitado Antes");
  const btn = page.getByRole("button", { name: "Ver prévia" }); await btn.click();
  const dialog = page.getByRole("dialog", { name: "Prévia da loja" }); await expect(dialog).toBeVisible();
  await expect(shop(page).getByTestId("faixa-parceiro")).toContainText("Digitado Antes");
  await expect(dialog.getByRole("button", { name: "Fechar prévia" })).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("button", { name: "Escuro", exact: true })).toBeFocused();   // o foco não sai da prévia
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(btn).toBeFocused();
  // nome no limite, sem espaço, em tela estreita: sem rolagem lateral (r253 N-1)
  await page.setViewportSize({ width: 320, height: 700 }); await page.getByLabel("Nome do parceiro").fill("M".repeat(60)); await btn.click();
  await expect.poll(() => dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await page.keyboard.press("Escape"); await page.getByLabel("Nome do parceiro").fill("Digitado Antes");
  await expect(page.getByLabel("Nome do parceiro")).toHaveValue("Digitado Antes");
});

// r253 F-1: o React 19 restaura rádios e caixas depois da resposta da ação; a prévia seguia na escolha nova e a 2ª tentativa mandava a antiga
test("recusado e reenviado: chega ao servidor o que a tela e a prévia mostram", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const sent = await recordFormSent(page);
  await staffLogin(page, E2E_STAFF.admin); await page.goto("/admin/parceiros/novo"); await page.waitForLoadState("networkidle");
  const form = page.locator("#partner-new"); const code = form.locator('input[name="stepUpCode"]');
  await form.getByLabel("Nome do parceiro").fill("Recusado E2E"); await form.getByLabel("Apelido do link").fill(`recusado-${Date.now().toString(36)}`); await form.getByLabel("Desconto (%)").fill("99");   // acima do teto: o SERVIDOR recusa, com ou sem confirmação recente do código
  await form.locator('input[name="color"][value="livre"]').check(); await form.getByLabel("Cor do fundo", { exact: true }).fill("#0f3d8a");
  await form.locator('input[name="pos_cartoes"]').uncheck(); await form.locator('input[name="logo_topo"]').uncheck();
  await form.locator('input[name="logoPlate"][value="clara"]').check(); await form.locator('input[name="isActive"]').uncheck();
  await fillStepUp(page); if (!(await code.inputValue())) await code.fill("000000");

  let block = false;                                                                    // o 2º envio só é lido: nenhum parceiro é criado
  await page.route("**/admin/parceiros/novo", (route) => (block && route.request().method() === "POST" ? route.abort() : route.continue()));
  const save = form.getByRole("button", { name: "Criar parceiro" });
  await save.click(); await expect(form.getByText("o mesmo teto dos cupons", { exact: false })).toBeVisible(); await expect(save).toBeEnabled();
  await expect(code).toHaveValue("");                                                   // o código recusado não fica no campo
  await expect(form.locator('input[name="color"][value="livre"]')).toBeChecked(); await expect(form.locator('input[name="isActive"]')).not.toBeChecked();
  await expect(shop(page).getByTestId("faixa-parceiro")).toHaveCSS("background-color", "rgb(15, 61, 138)");
  block = true; await save.click(); await expect.poll(sent.count).toBe(2);
  const [first, second] = await sent.all();
  expect(first).toMatchObject({ name: ["Recusado E2E"], color: ["livre"], colorBg: ["#0f3d8a"], logoPlate: ["clara"] });
  expect(first).not.toHaveProperty("pos_cartoes"); expect(first).not.toHaveProperty("isActive");
  expect(second).toEqual(first);
});

// r253 F-2: `sticky` cria camada própria; com o menu recolhido (z-20), ele ficava por cima da prévia ampliada
test("menu lateral recolhido não fica por cima da prévia ampliada", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 }); await openPartner(page);
  await page.getByRole("button", { name: "Recolher menu" }).click();
  await page.getByTestId("previa-parceiro").getByRole("button", { name: "Ampliar" }).click();
  await expect(page.getByRole("dialog", { name: "Prévia da loja" })).toBeVisible();
  expect(await page.evaluate(() => !!document.elementFromPoint(20, 300)?.closest('[data-testid="previa-parceiro"]'))).toBe(true);
  await page.keyboard.press("Escape"); await page.getByRole("button", { name: "Expandir menu" }).click();
});
