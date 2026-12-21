import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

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
  await expect(page.getByLabel("Nome do parceiro")).toHaveValue("Digitado Antes");
});
