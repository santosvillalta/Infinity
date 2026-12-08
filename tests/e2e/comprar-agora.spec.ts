import { expect, test, type Page } from "@playwright/test";
import { E2E_ACCOUNTS } from "../../scripts/e2e/accounts";

/**
 * R-210 / R-211 / R-212 (docs/03-funcionalidades/R-210_COMPRAR_AGORA.md) — "Comprar agora" na caixa de compra: põe o pack/quantidade no
 * carrinho (sem somar no reenvio) e leva ao checkout de sempre; com outros itens no carrinho, o checkout avisa. Cabeçalho opaco e caixa
 * de compra sempre abaixo dele. Dados: prepare-db + prepare-preview + prepare-accounts (pixel com packs e estoque grande; receptora com
 * estoque pequeno; Ana com senha). Pedidos só no banco de teste.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const RECEPTORA = "/p/receiving-card-dh7508";
const DEMO = "/p/exemplo/pixel-p39";
const comprarAgora = (page: Page) => page.getByTestId("comprar-agora");
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
async function open(page: Page, href: string) { await page.goto(href); await page.waitForLoadState("networkidle"); }   // clique só depois da hidratação
async function pick500x2(page: Page) {
  await open(page, PIXEL);
  await page.getByRole("radio", { name: /^500 unidades/ }).check();
  await page.getByRole("button", { name: "Aumentar" }).click();
  await expect(page.getByLabel("Quantidade de pacotes")).toHaveValue("2");
}
const pixelLine = (page: Page) => page.getByRole("listitem").filter({ hasText: "Pixel/lâmpada LED P3.9 outdoor" });

test.describe("R-210 — Comprar agora (computador)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("visitante: o pack e a quantidade vão direto ao checkout; repetir não soma (R-211); um item só = sem aviso", async ({ page }) => {
    await pick500x2(page);
    await expect(comprarAgora(page)).toBeVisible();
    await expect(page.getByRole("button", { name: /Adicionar ao carrinho/ })).toBeVisible();
    await comprarAgora(page).click();
    await page.waitForURL(/\/checkout\?via=comprar-agora$/);
    await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible();
    await expect(page.getByTestId("aviso-comprar-agora")).toHaveCount(0);
    // o cliente volta e clica de novo (ou a resposta se perdeu): o carrinho continua com 2 pacotes, não 4
    await pick500x2(page); await comprarAgora(page).click(); await page.waitForURL(/\/checkout/);
    await page.goto("/carrinho");
    await expect(pixelLine(page)).toHaveCount(1);
    await expect(pixelLine(page)).toContainText(/Pack:\s*500 unidades/);
    await expect(pixelLine(page)).toContainText(/Total físico:\s*1\.000 unidades/);
  });

  test("com outro item no carrinho: os dois entram no pedido e o checkout avisa antes de pagar; nada some do carrinho", async ({ page }) => {
    await open(page, RECEPTORA);
    await page.getByRole("button", { name: /Adicionar ao carrinho/ }).click();
    await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
    await open(page, PIXEL);
    await comprarAgora(page).click();
    await page.waitForURL(/\/checkout\?via=comprar-agora$/);
    await expect(page.getByTestId("aviso-comprar-agora")).toContainText("também inclui os outros itens");
    await page.goto("/carrinho");
    await expect(page.getByText("2 itens").first()).toBeVisible();
    // pelo carrinho (sem o "Comprar agora") o checkout não mostra o aviso
    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible();
    await expect(page.getByTestId("aviso-comprar-agora")).toHaveCount(0);
  });

  test("quantidade adulterada/acima do estoque: o servidor recusa, a mensagem aparece e o cliente fica na página; nada entra no carrinho", async ({ page }) => {
    await open(page, RECEPTORA);
    // simula página velha ou formulário adulterado: a tela limita ao estoque, o servidor confere de novo
    // (troca o valor NO envio: o React repõe o campo controlado a cada render, então mudar antes do clique não chegaria ao servidor)
    await page.evaluate(() => window.addEventListener("submit", () => {
      (document.querySelector('#form-carrinho input[name="quantity"]') as HTMLInputElement).value = "50"; }, true));
    await comprarAgora(page).click();
    await expect(page.getByRole("alert").filter({ hasText: /estoque|disponível/ })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${RECEPTORA}$`));
    await expect(comprarAgora(page)).toBeEnabled();
    await page.goto("/carrinho");
    await expect(page.getByRole("heading", { name: "Seu carrinho está vazio." })).toBeVisible();
  });

  test("cliente com conta: Comprar agora leva ao checkout já preenchido com os dados da conta", async ({ page }) => {
    const email = "bruno.teste@exemplo.com";
    await open(page, "/entrar");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[email]);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/entrar"));
    await open(page, PIXEL);
    await comprarAgora(page).click();
    await page.waitForURL(/\/checkout\?via=comprar-agora/);   // sem "$": o carrinho salvo da conta pode já ter este item (aviso M-1)
    await expect(page.getByText("Você está comprando com a sua conta.")).toBeVisible();
    await expect(page.getByLabel("E-mail da conta")).toHaveValue(email);
  });

  test("M-1 (r218): a mesma opção já estava no carrinho com outra quantidade → o checkout avisa 'tinha 3, agora 1'", async ({ page }) => {
    await open(page, PIXEL);
    await page.getByRole("button", { name: "Aumentar" }).click(); await page.getByRole("button", { name: "Aumentar" }).click();
    await expect(page.getByLabel("Quantidade de pacotes")).toHaveValue("3");
    await page.getByTestId("adicionar-carrinho").click();
    await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
    await open(page, PIXEL);                                         // volta à página: a quantidade mostrada é 1
    await comprarAgora(page).click();
    await page.waitForURL(/\/checkout\?via=comprar-agora&item=[0-9a-f-]+&antes=3$/);
    await expect(page.getByTestId("aviso-quantidade-trocada")).toContainText("Você já tinha 3 pacotes de Pixel/lâmpada LED P3.9 outdoor no carrinho; agora são 1 pacote");
    await expect(page.getByTestId("aviso-comprar-agora")).toHaveCount(0);   // um item só
  });

  test("M-2 (r218): teclado na parte de baixo da caixa fixa (frete por CEP) — o item focado aparece na tela", async ({ page }) => {
    await open(page, PIXEL); await longDescription(page);
    await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
    await comprarAgora(page).focus();
    const frete = page.locator("summary", { hasText: "Frete e prazo" });
    for (let i = 0; i < 15 && !(await frete.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(frete).toBeFocused();
    const inView = (sel: string) => page.evaluate((s) => { const r = document.querySelector(s)!.getBoundingClientRect();
      return r.bottom <= innerHeight && r.top >= document.querySelector("header")!.getBoundingClientRect().bottom; }, sel);
    await expect.poll(() => inView('[data-testid="caixa-compra"] summary')).toBe(true);
    await page.keyboard.press("Enter"); await page.keyboard.press("Tab");          // abre o frete e vai ao campo de CEP
    await expect(page.getByLabel("CEP de entrega")).toBeFocused();
    await expect.poll(() => inView('[data-testid="caixa-compra"] input[autocomplete="postal-code"]')).toBe(true);
  });

  test("R-212: ao rolar, o topo da caixa fica abaixo do cabeçalho, os dois botões na tela e o cabeçalho é opaco", async ({ page }) => {
    await open(page, PIXEL); await longDescription(page);
    // rola o bastante para a caixa grudar, sem chegar ao fim da área de compra (lá ela sai junto com a seção, como toda caixa fixa)
    await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
    const m = await measure(page);
    expect(m.boxTop).toBeGreaterThanOrEqual(m.headerBottom);        // o topo ("Preço") nunca atrás do cabeçalho quando a compra cabe
    expect(m.buyTop).toBeGreaterThanOrEqual(m.headerBottom); expect(m.addBottom).toBeLessThanOrEqual(m.vh);
    expect(m.bg).toMatch(/^rgb\(/);                                 // sem transparência (rgba com alfa < 1 = translúcido)
  });
});

/** Descrição longa como a dos produtos reais (a do banco de teste é curta e a seção acabaria antes de a caixa grudar): só espaço na tela. */
const longDescription = (page: Page) => page.evaluate(() => {
  const s = document.createElement("div"); s.style.height = "2400px"; s.dataset.testid = "descricao-longa-simulada";
  document.querySelector('[data-testid="caixa-compra"]')!.parentElement!.previousElementSibling!.appendChild(s);
});
/** posições na tela: cabeçalho, topo da caixa, botões e a cor do fundo do cabeçalho */
const measure = (page: Page) => page.evaluate(() => {
  const header = document.querySelector("header")!; const box = document.querySelector('[data-testid="caixa-compra"]')!;
  const buy = document.querySelector('[data-testid="comprar-agora"]')!; const add = document.querySelector('[data-testid="adicionar-carrinho"]')!;
  return { headerBottom: header.getBoundingClientRect().bottom, boxTop: box.getBoundingClientRect().top, buyTop: buy.getBoundingClientRect().top,
    addBottom: add.getBoundingClientRect().bottom, vh: innerHeight, bg: getComputedStyle(header.querySelector(":scope > div[aria-hidden]")!).backgroundColor };
});

test.describe("R-212 — caixa de compra (tablet deitado, tela baixa com packs)", () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("quando nem a compra cabe abaixo do cabeçalho, a caixa não gruda (sem top negativo) e os botões se alcançam rolando — nada rola por dentro da caixa", async ({ page }) => {
    await open(page, PIXEL); await longDescription(page);
    await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
    const m = await measure(page);
    const solta = await page.getByTestId("caixa-compra").evaluate((el) => (el as HTMLElement).style.position === "static");   // Arq 46: não coube → rola normal
    if (!solta) {                                                   // coube: grudada, topo abaixo do cabeçalho e os dois botões na tela
      expect(m.boxTop).toBeGreaterThanOrEqual(m.headerBottom - 1);
      expect(m.buyTop).toBeGreaterThanOrEqual(m.headerBottom - 1);
      expect(m.addBottom).toBeLessThanOrEqual(m.vh);
    }
    for (const id of ["comprar-agora", "adicionar-carrinho"]) { const b = page.getByTestId(id); await b.scrollIntoViewIfNeeded(); await expect(b).toBeInViewport({ ratio: 1 }); }
    expect(await page.getByTestId("caixa-compra").evaluate((el) => getComputedStyle(el).overflowY)).toBe("visible");
  });
});

test.describe("R-210 — Comprar agora (celular)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("botões inteiros e tocáveis, sem vazar para os lados; Comprar agora leva ao checkout", async ({ page }) => {
    await open(page, PIXEL);
    await noOverflow(page);
    const b = (await comprarAgora(page).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
    await comprarAgora(page).tap();
    await page.waitForURL(/\/checkout\?via=comprar-agora$/);
    await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible();
  });

  test("sem compra possível (página de exemplo) não há Comprar agora", async ({ page }) => {
    const r = await page.goto(DEMO);
    test.skip(r?.status() === 404, "página de exemplo só existe em desenvolvimento");
    await expect(comprarAgora(page)).toHaveCount(0);
  });
});
