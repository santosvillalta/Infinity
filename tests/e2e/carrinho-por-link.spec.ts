import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-232 (docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md): o caminho inteiro, no computador e no celular — a Administração monta e
 * gera o link; o cliente abre, põe no carrinho e chega ao checkout; um produto indisponível; link desligado. Os produtos são do próprio
 * teste (scripts/e2e/shared-cart-fixture.ts): nenhum preço, total, número ou ordem dos dados das outras fixtures é suposto.
 */
type Produto = { sku: string; name: string };
const fx = (...args: string[]) => execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/shared-cart-fixture.ts", ...args], { encoding: "utf8" });
const DINHEIRO = /R\$\s*[\d.]+,\d{2}/;
const semRolagemLateral = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
/** cliente sem conta e sem carrinho: um navegador novo */
async function cliente(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport });
  return context.newPage();
}
const item = (page: Page, p: Produto) => page.getByRole("listitem").filter({ hasText: p.name });
const colocar = (page: Page) => page.getByRole("button", { name: "Colocar no meu carrinho" });

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe.serial(`R-232 — carrinho por link (${nome})`, () => {
    test.use({ viewport });
    const marca = `${nome.slice(0, 3)}-${Date.now().toString(36)}`;
    let unidade: Produto, pacote: Produto, caminho = "", painel = "";

    test.beforeAll(() => { ({ unidade, pacote } = JSON.parse(fx("criar", marca).trim().split("\n").at(-1)!)); });
    test.afterAll(() => { fx("retirar", marca); });

    test("a Administração monta o carrinho e gera o link", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/carrinhos/novo");
      await page.waitForLoadState("networkidle");                        // digitar só depois de a tela estar pronta
      await page.getByLabel("Nome para você reconhecer").fill(`Link do teste ${marca}`);
      for (const p of [unidade, pacote]) {
        await page.getByLabel("Buscar por nome ou código").fill(p.sku);
        await page.getByRole("button", { name: new RegExp(p.sku) }).click();
      }
      await page.getByRole("button", { name: `Aumentar ${pacote.name}` }).click();
      await expect(page.getByText("Total hoje, sem frete").locator("..")).toContainText(DINHEIRO, { timeout: 90_000 });
      await semRolagemLateral(page);
      await page.getByRole("button", { name: "Gerar link" }).click();
      await page.waitForURL(/\/admin\/carrinhos\/[0-9a-f-]{36}$/, { timeout: 120_000 });
      painel = new URL(page.url()).pathname;
      const endereco = (await page.locator("code", { hasText: "/separado/" }).innerText()).trim();
      caminho = new URL(endereco).pathname;
      await expect.poll(() => page.getByAltText(/^Prévia/).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0), { timeout: 90_000 }).toBe(true);
      await semRolagemLateral(page);
    });

    test("o cliente abre o link, coloca no carrinho e chega ao checkout", async ({ browser }) => {
      const page = await cliente(browser, viewport);
      await page.goto(caminho);
      await expect(page.getByRole("heading", { name: "Separamos estes produtos para você" })).toBeVisible();
      await expect(item(page, unidade)).toContainText("1 unidade");
      await expect(item(page, pacote)).toContainText("2 pacotes de 100 unidades · 200 unidades");
      await expect(item(page, unidade)).toContainText(DINHEIRO);
      await semRolagemLateral(page);
      await page.waitForLoadState("networkidle");
      await colocar(page).click();
      await page.waitForURL(/\/carrinho$/, { timeout: 90_000 });
      await expect(item(page, unidade)).toHaveCount(1);
      await expect(item(page, pacote)).toHaveCount(1);
      // abrir o link e clicar de novo não soma
      await page.goto(caminho);
      await page.waitForLoadState("networkidle");
      await colocar(page).click();
      await page.waitForURL(/\/carrinho$/, { timeout: 90_000 });
      await expect(item(page, pacote)).toContainText(/Total físico:\s*200 unidades/);
      await page.goto("/checkout");
      await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible();
      await expect(page.getByText(unidade.name).first()).toBeAttached();
      await expect(page.getByText(pacote.name).first()).toBeAttached();
      // resumo da compra: com 1 pacote, o total físico não repete o rótulo
      await expect(page.getByText("2 pacotes de 100 unidades · 200 unidades").first()).toBeAttached();
      await page.context().close();
    });

    test("produto indisponível: aparece marcado e só o outro vai para o carrinho", async ({ browser }) => {
      fx("pausar", unidade.sku);
      try {
        const page = await cliente(browser, viewport);
        await page.goto(caminho);
        await expect(item(page, unidade)).toContainText("Indisponível no momento");
        await expect(item(page, pacote)).not.toContainText("Indisponível no momento");
        await expect(page.getByText("1 produto está indisponível e não vai para o carrinho.")).toBeVisible();
        await page.waitForLoadState("networkidle");
        await colocar(page).click();
        await page.waitForURL(/\/carrinho\?indisponiveis=1$/, { timeout: 90_000 });
        await expect(page.getByText("1 produto não entrou no carrinho, porque ficou indisponível.")).toBeVisible();
        await expect(item(page, pacote)).toHaveCount(1);
        await expect(item(page, unidade)).toHaveCount(0);
        await semRolagemLateral(page);
        await page.context().close();
      } finally { fx("reativar", unidade.sku); }
    });

    test("link desligado: o cliente não vê mais os produtos", async ({ page, browser }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto(painel);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Desligar" }).click();
      await expect(page.getByText("Desligado", { exact: true })).toBeVisible({ timeout: 90_000 });
      const visitante = await cliente(browser, viewport);
      await visitante.goto(caminho);
      await expect(visitante.getByRole("heading", { name: "Este link não está mais disponível" })).toBeVisible();
      await expect(visitante.getByText(unidade.name)).toHaveCount(0);
      await expect(colocar(visitante)).toHaveCount(0);
      await semRolagemLateral(visitante);
      await visitante.context().close();
    });
  });
}
