import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * Arq 51, PR 2 (R-221 — docs/03-funcionalidades/LINK_PARCEIRO.md §14): o dono escreve os textos, escolhe a cor (o painel avisa e o servidor
 * recusa a ilegível), vê a prévia no celular e no computador, envia a logo, e quem vem pelo link vê a faixa com a logo. Cria um parceiro SÓ
 * deste teste (apelido único por execução), para não mexer na RGBTech dos outros testes. A logo é uma imagem gerada aqui (não a de um parceiro
 * real). O preço público, o JSON-LD e os metadados não ganham desconto nem logo.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const SLUG = `aparencia-${Date.now().toString(36)}`;
const NAME = "Parceira E2E";
async function open(page: Page, href: string) { await page.goto(href); await page.waitForLoadState("networkidle"); }

test.describe("Arq 51 PR 2 — aparência do parceiro (painel → loja)", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("textos, cor com contraste, prévia, logo → a faixa da loja mostra tudo, só para quem tem o link", async ({ page, browser }) => {
    test.setTimeout(300_000);
    await staffLogin(page, E2E_STAFF.admin);
    await open(page, "/admin/parceiros/novo");
    const form = page.locator("#partner-new");
    await form.getByLabel("Nome do parceiro").fill(NAME);
    await form.getByLabel("Apelido do link").fill(SLUG);

    // texto com HTML: o painel já avisa; variável de outra posição também
    const topo = form.getByLabel("Texto: Faixa no topo do site");
    await topo.fill("<b>Oi</b> {parceiro}");
    await expect(form.getByText("O texto não pode ter < nem >.", { exact: false })).toBeVisible();
    await topo.fill("Olá, cliente *{parceiro}*! {desconto} de desconto até {validade}.");
    await form.getByLabel("Texto: Linha no e-mail de confirmação do pedido").fill("Desconto {desconto}");
    await expect(form.getByText("A variável {desconto} não vale nesta posição.", { exact: false })).toBeVisible();
    await form.getByLabel("Texto: Linha no e-mail de confirmação do pedido").fill("Parceria {parceiro}");

    // a prévia ao vivo já mostra o texto novo (parceiro-previa.spec.ts confere o resto)
    await expect(page.getByTestId("previa-parceiro").frameLocator("iframe").getByTestId("faixa-parceiro")).toContainText(`Olá, cliente ${NAME}! 10% de desconto`);

    // cor livre ilegível: o painel avisa ao vivo e o SERVIDOR recusa salvar
    await form.getByLabel("Outra cor (escolher)").check();
    await form.getByLabel("Cor do fundo", { exact: true }).fill("#777777");
    await form.getByLabel("Texto claro (branco)").check();
    await expect(page.getByTestId("contraste")).toContainText("Ilegível: contraste 4,47:1");
    await fillStepUp(page);
    await form.getByRole("button", { name: "Criar parceiro" }).click();
    await expect(form.getByText("Com esta cor o texto fica ilegível", { exact: false })).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/parceiros\/novo/);

    // cor legível → cria
    await form.getByLabel("Cor do fundo", { exact: true }).fill("#0f3d8a");
    await expect(page.getByTestId("contraste")).toContainText("Legível");
    await fillStepUp(page);
    await form.getByRole("button", { name: "Criar parceiro" }).click();
    await page.waitForURL(/\/admin\/parceiros\/[0-9a-f-]{36}/);

    // logo: SVG recusado pelo próprio campo; PNG enviado
    const logo = await sharp({ create: { width: 145, height: 99, channels: 3, background: "#000000" } })
      .composite([{ input: Buffer.from('<svg width="145" height="99"><rect x="20" y="20" width="105" height="59" rx="8" fill="#1fe07a"/></svg>'), top: 0, left: 0 }]).png().toBuffer();
    const file = page.getByLabel("Enviar a logo");
    await file.setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg onload='alert(1)'/>") });
    await expect(page.getByText("SVG não é aceito", { exact: false })).toBeVisible();
    await file.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logo });
    await page.getByRole("button", { name: "Enviar logo" }).click();
    await expect(page.getByText("Logo enviada.", { exact: false })).toBeVisible({ timeout: 20_000 });   // envio de arquivo + gravação
    await expect(page.getByTestId("logo-atual").getByRole("img", { name: NAME })).toHaveCount(2);
    await expect(page.getByTestId("previa-parceiro").frameLocator("iframe").getByTestId("logo-parceiro").first()).toBeVisible();

    // cliente: sem o link, nada; com o link, a faixa com o texto, a cor e a logo — o JSON-LD e os metadados sem logo
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const shop = await ctx.newPage();
    await open(shop, PIXEL);
    await expect(shop.getByTestId("faixa-parceiro")).toHaveCount(0);
    await open(shop, `/parceiro/${SLUG}?para=${encodeURIComponent(PIXEL)}`);
    const faixa = shop.getByTestId("faixa-parceiro");
    await expect(faixa).toContainText(`Olá, cliente ${NAME}! 10% de desconto até`);
    expect(await faixa.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(15, 61, 138)");
    const img = faixa.getByRole("img", { name: NAME });
    await expect(img).toBeVisible();
    expect(await img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);       // a versão leve (ou o original) carregou
    expect((await faixa.getByTestId("logo-parceiro").boundingBox())!.height).toBeLessThanOrEqual(32.5);   // celular: 32 px
    // PR 3: a MESMA logo do painel carrega no produto, no cartão, no carrinho e no início, com altura para o nome dela continuar legível
    const loaded = async (where: string, scope: ReturnType<Page["locator"]>) => {
      const plate = scope.getByTestId("logo-parceiro").filter({ visible: true }).first();
      await plate.scrollIntoViewIfNeeded(); await expect(plate, where).toBeVisible();
      await expect.poll(() => plate.locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth), { message: where }).toBeGreaterThan(0);
      expect((await plate.boundingBox())!.height, where).toBeGreaterThanOrEqual(27.5);
    };
    const main = shop.locator("main");
    await loaded("produto", shop.getByTestId("preco-parceiro"));
    await shop.getByRole("radio", { name: /^100 unidades/ }).check();
    await shop.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
    await expect(shop.getByText(/Adicionado ao carrinho/)).toBeVisible();
    for (const [where, href] of [["cartão do catálogo", "/c"], ["carrinho", "/carrinho"], ["início", "/"]] as const) { await open(shop, href); await loaded(where, main); }
    await shop.setViewportSize({ width: 320, height: 700 }); await open(shop, "/c"); await loaded("cartão em 320 px", main);
    expect(await shop.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shop.setViewportSize({ width: 390, height: 844 }); await open(shop, PIXEL);
    const head = await shop.locator("head").innerHTML();
    expect(head).not.toContain("/partners/");
    const ld = (await shop.locator('script[type="application/ld+json"]').allTextContents()).join("\n");
    expect(ld).not.toContain("/partners/");
    expect(ld).not.toContain(NAME);
    expect(await shop.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);   // sem rolagem lateral
    await ctx.close();
  });
});
