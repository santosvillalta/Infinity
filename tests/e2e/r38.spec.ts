import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS } from "../../scripts/e2e/accounts";

/**
 * R-38 (3ª revisão) — página do pedido pelo CLIENTE, desktop e celular: pedido já pago/enviado com legado AMBÍGUO (nenhum
 * pagamento identificado) e pedido ESTORNADO cujo pagamento ainda guarda o QR do Pix antigo. Nunca há formulário de pagamento,
 * QR do Pix, boleto ou "Pagar"; o estado é neutro e verdadeiro. 4ª revisão: pedido AGUARDANDO pagamento cujo Pix/boleto foi
 * estornado antes da aprovação local também nunca mostra o instrumento antigo. (O caso "gateway pronto" é coberto pelo teste do componente:
 * neste E2E o gateway padrão não tem credencial por desenho — a configuração do Playwright recusa credencial real.)
 */
const FABIO = "fabio.teste@exemplo.com";
const SHOTS = "test-results/r38"; mkdirSync(SHOTS, { recursive: true });
const pageErrors: string[] = [];
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); pageErrors.length = 0; });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
type Probe = { ambiguous: { orderId: string }; shipped: { orderId: string }; refunded: { orderId: string }; closedPix: { orderId: string }; closedBoleto: { orderId: string } };
const probe = () => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage25.ts", "--paid-states-probe"],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as Probe;

async function fabio(browser: Browser, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|cannot contain a nested|cannot be a child|unique "key"/.test(m.text())) pageErrors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(FABIO); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[FABIO]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
  return { ctx, page };
}
const box = (page: Page) => page.locator("section[aria-labelledby='pagamento-t']");
async function noPaymentOffer(page: Page) {
  const b = box(page);
  await expect(b.locator("form")).toHaveCount(0);
  await expect(b.getByRole("button", { name: /Pagar/ })).toHaveCount(0);
  await expect(b.getByAltText("QR Code do PIX")).toHaveCount(0);
  await expect(b.getByText(/00020126|Abrir boleto|Pague pelo PIX|Forma de pagamento/)).toHaveCount(0);
}

test.describe.serial("R-38 — pedido já pago/estornado nunca oferece pagamento (cliente, desktop e celular)", () => {
  let P: Probe;
  test.beforeAll(() => { P = probe(); });

  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    test(`legado ambíguo pago e enviado + estornado com QR antigo — ${viewport.width}px`, async ({ browser }) => {
      const { ctx, page } = await fabio(browser, viewport);
      for (const [key, state] of [["ambiguous", "settled-unidentified"], ["shipped", "settled-unidentified"], ["refunded", "refunded"]] as const) {
        await page.goto(`/pedido/${P[key].orderId}`);
        await expect(box(page)).toHaveAttribute("data-payment-state", state);
        await noPaymentOffer(page);
        if (state === "refunded") await expect(box(page).getByText(/foi estornado/)).toBeVisible();
        else await expect(box(page).getByText(/Não é preciso pagar nada agora/)).toBeVisible();
        await noOverflow(page);
        await page.screenshot({ path: `${SHOTS}/cliente-${key}-${viewport.width}.png`, fullPage: true });
      }
      await ctx.close();
    });

    // R-38 (4ª revisão): estorno ANTES da aprovação local — pedido aguardando pagamento, Pix/boleto antigos guardados. Neste
    // E2E o gateway não tem credencial (por desenho): orientação neutra, sem instrumento, formulário nem promessa de envio.
    test(`aguardando pagamento com Pix/boleto ESTORNADOS antes da aprovação — ${viewport.width}px`, async ({ browser }) => {
      const { ctx, page } = await fabio(browser, viewport);
      for (const key of ["closedPix", "closedBoleto"] as const) {
        await page.goto(`/pedido/${P[key].orderId}`);
        await expect(box(page).locator("[data-payment-state='instrument-closed']")).toBeVisible();
        await noPaymentOffer(page);
        await expect(box(page).getByText(/foi estornado e não vale mais/)).toBeVisible();
        await expect(box(page).getByText(/itens estão separados|preparar o envio/)).toHaveCount(0);
        await expect(box(page).getByText(/fale conosco/).first()).toBeVisible();
        await noOverflow(page);
        await page.screenshot({ path: `${SHOTS}/cliente-${key}-${viewport.width}.png`, fullPage: true });
      }
      await ctx.close();
    });
  }
});
