import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Arq 48 (dono, 08/12/2026) — na página do produto (/p/...) o balão "Vai comprar em quantidade? Fale com a gente e negocie." do botão
 * flutuante do WhatsApp NÃO abre, em tela nenhuma: em notebook 1366×768 ele cobria o "Adicionar ao carrinho" da caixa de compra fixa
 * (achado do Arq 35 em produção 93a9675d). O BOTÃO flutuante continua e, nas outras páginas (catálogo, início), o balão aparece como antes.
 * Doc: docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md. Regra única em `noteHiddenOn` (src/components/store/whatsapp-fab.tsx).
 *
 * O banco de teste nasce SEM número de WhatsApp (sem número não existe botão nem balão): este spec liga um número FICTÍCIO só enquanto roda
 * (scripts/e2e/whatsapp-number.ts) e devolve o valor anterior no fim. O E2E tem 1 worker, então nenhum outro spec enxerga o botão.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const nota = (page: Page) => page.getByTestId("balao-quantidade");
const botaoZap = (page: Page) => page.locator("a.st-wa");
const fx = (...args: string[]) => execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/whatsapp-number.ts", ...args], { env: process.env, encoding: "utf8" });
let anterior = "[CONFIGURAR_WHATSAPP]";

test.describe.configure({ mode: "serial" });
test.beforeAll(() => { anterior = (JSON.parse(fx("set").trim().split("\n").pop()!) as { anterior: string }).anterior; });
test.afterAll(() => { fx("restore", anterior); });

/** o balão sai do ícone 2,5 s depois de a página abrir (CSS); 4,5 s cobrem o atraso + a animação: se existisse, já estaria visível */
const ESPERA_DO_BALAO_MS = 4500;

async function abreProduto(page: Page) { await page.goto(PIXEL); await page.waitForLoadState("networkidle"); await expect(page.getByTestId("caixa-compra")).toBeVisible(); }

for (const vp of [{ width: 1366, height: 768 }, { width: 1440, height: 800 }, { width: 390, height: 844 }]) {
  test.describe(`produto — ${vp.width}×${vp.height}: sem balão`, () => {
    test.use({ viewport: vp, ...(vp.width < 500 ? { hasTouch: true, isMobile: true } : {}) });

    test("o balão não existe (nem depois do atraso da animação), o botão do WhatsApp continua e a compra fica livre", async ({ page }) => {
      await abreProduto(page);
      await expect(botaoZap(page), "o botão flutuante do WhatsApp continua").toBeVisible();
      await expect(botaoZap(page)).toHaveAttribute("aria-label", "Falar no WhatsApp");
      await page.waitForTimeout(ESPERA_DO_BALAO_MS);
      await expect(nota(page)).toHaveCount(0);                                          // nem escondido por CSS: nem existe na página
      await expect(page.getByRole("button", { name: "Fechar o aviso de compra em grande volume" })).toHaveCount(0);
      // nenhum elemento de aviso do botão (aside do balão) cobre os botões de compra: o que está na frente de cada um é ele mesmo
      for (const id of vp.width >= 1024 ? ["adicionar-carrinho", "comprar-agora"] : []) {   // celular: a barra de compra fixa tem os próprios botões e pode cobrir os da caixa; lá vale só "não há balão"
        const b = page.getByTestId(id); await b.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
        await expect(b).toBeInViewport({ ratio: 1 });
        const naFrente = await b.evaluate((el) => { const r = el.getBoundingClientRect(); const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!topo && (el === topo || el.contains(topo)); });
        expect(naFrente, `${id}: algo está na frente do botão`).toBe(true);
      }
      // o cartão de compra em quantidade que já mora na caixa de compra continua lá (é ele que atende quem quer negociar)
      await expect(page.getByTestId("caixa-compra").getByText(/Vai comprar em quantidade\?/)).toBeVisible();
    });
  });
}

test.describe("fora do produto: nada muda (1366×768)", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  for (const rota of ["/c", "/"]) {
    test(`${rota}: o balão sai do ícone, tem o texto de sempre, a mensagem pronta e o X que fecha`, async ({ page }) => {
      await page.goto(rota); await page.waitForLoadState("networkidle");
      await expect(botaoZap(page)).toBeVisible();
      await expect(nota(page)).toBeVisible({ timeout: 8000 });
      await expect(nota(page)).toContainText(/Vai comprar em quantidade\?\s*Fale com a gente e negocie\./);   // título e frase são dois blocos: sem espaço no texto bruto
      expect(decodeURIComponent((await nota(page).getByRole("link").getAttribute("href"))!)).toContain("Olá! Quero comprar em quantidade e negociar.");
      await page.getByRole("button", { name: "Fechar o aviso de compra em grande volume" }).click();
      await expect(nota(page)).toHaveCount(0);
      await expect(botaoZap(page)).toBeVisible();                                       // fechar o balão não tira o botão
    });
  }

  test("navegando do catálogo para o produto e de volta: o balão some no produto e volta no catálogo (a regra segue a rota, sem recarregar)", async ({ page }) => {
    await page.goto("/c"); await page.waitForLoadState("networkidle");
    await expect(nota(page)).toBeVisible({ timeout: 8000 });
    await page.locator('a[href^="/p/"]').first().click();
    await page.waitForURL(/\/p\//);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(ESPERA_DO_BALAO_MS);
    await expect(nota(page)).toHaveCount(0);
    await expect(botaoZap(page)).toBeVisible();
    await page.goBack(); await page.waitForURL(/\/c(\?|$)/);
    await expect(nota(page)).toBeVisible({ timeout: 8000 });
  });
});
