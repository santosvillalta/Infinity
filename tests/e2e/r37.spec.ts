import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * R-37 — cobrança com resultado NÃO confirmado. Gateway de TESTE (PAYMENT_GATEWAY_MODE=fixture): a fixture pede a cobrança
 * Pix pelo serviço real e o gateway de teste a CRIA e perde a resposta (timeout). Prova na tela: o cliente vê "Estamos
 * confirmando seu pagamento" — nunca "pague de novo"/"recusado"; o painel mostra "Resultado ainda não confirmado", esconde
 * o cancelamento e oferece "Verificar situação no Mercado Pago", que só CONSULTA e liga a MESMA cobrança ao pedido; depois
 * disso o cliente vê as instruções do Pix daquela cobrança.
 */
const FABIO = "fabio.teste@exemplo.com";
const SHOTS = "test-results/r37"; mkdirSync(SHOTS, { recursive: true });
const pageErrors: string[] = [];
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); pageErrors.length = 0; });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
const probe = () => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage25.ts", "--payment-probe"],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as { orderId: string; orderNumber: string; paymentId: string };

function watch(page: Page) {
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|cannot contain a nested|cannot be a child|unique "key"/.test(m.text())) pageErrors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
}
async function staff(browser: Browser, who: "admin" | "atendimento", viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill(E2E_STAFF[who].email); await page.getByLabel(/senha/i).fill(E2E_STAFF[who].password);
  await page.getByRole("button", { name: /entrar/i }).click(); await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
  return { ctx, page };
}
async function fabio(browser: Browser, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(FABIO); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[FABIO]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
  return { ctx, page };
}
const box = (page: Page) => page.locator("section[aria-labelledby='pagamento-t']");

test.describe.serial("R-37 — cobrança com resultado não confirmado", () => {
  let P: { orderId: string; orderNumber: string; paymentId: string };
  test.beforeAll(() => { P = probe(); });

  test("cliente: 'Estamos confirmando seu pagamento' — nunca 'pague de novo', recusado ou erro interno (desktop e celular)", async ({ browser }) => {
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      const { ctx, page } = await fabio(browser, viewport);
      await page.goto(`/pedido/${P.orderId}`);
      const b = box(page);
      await expect(b).toHaveAttribute("data-payment-state", "confirming");
      await expect(b.getByText("Estamos confirmando seu pagamento.")).toBeVisible();
      await expect(b.getByText(/Não é preciso pagar de novo/)).toBeVisible();
      await expect(b.getByRole("button", { name: "Verificar agora" })).toBeVisible();
      await expect(b.getByText(/recusad|tente novamente|gerar (o )?pix|pagar com/i)).toHaveCount(0);          // nenhuma oferta de nova cobrança
      expect(await page.content()).not.toMatch(/timeout|failure_code|invalid_response|external_reference/i);  // nada interno
      await noOverflow(page);
      await page.screenshot({ path: `${SHOTS}/cliente-confirmando-${viewport.width}.png`, fullPage: true });
      await ctx.close();
    }
  });

  test("painel: 'Resultado ainda não confirmado', sem cancelar, indicador na lista; atendimento só vê", async ({ browser }) => {
    const { ctx, page } = await staff(browser, "admin");
    await page.goto(`/admin/pedidos/${P.orderId}`);
    await expect(page.locator(`[data-payment-creation="unknown"]`).getByText("Resultado ainda não confirmado")).toBeVisible();
    await expect(page.getByText(/Não gere outra cobrança nem cancele o pedido/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Verificar situação no Mercado Pago" })).toBeVisible();
    await expect(page.getByRole("button", { name: /cancelar pedido/i })).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/pedido-cobranca-nao-confirmada-1280.png`, fullPage: true });
    await page.goto("/admin/pedidos");
    await expect(page.getByText(/cobrança\(s\) com resultado ainda não confirmado/)).toBeVisible();
    await page.getByRole("link", { name: "Ver pedidos" }).last().click();
    await expect(page).toHaveURL(/pagamento=sem_confirmacao/);
    await expect(page.getByRole("link", { name: new RegExp(`^#?${P.orderNumber}$`) }).first()).toBeVisible();
    await ctx.close();
    const m = await staff(browser, "admin", { width: 390, height: 844 });
    await m.page.goto(`/admin/pedidos/${P.orderId}`);
    await expect(m.page.getByRole("button", { name: "Verificar situação no Mercado Pago" })).toBeVisible();
    await noOverflow(m.page);
    await m.page.screenshot({ path: `${SHOTS}/pedido-cobranca-nao-confirmada-390.png`, fullPage: true });
    await m.ctx.close();
  });

  test("'Verificar situação no Mercado Pago' só consulta e liga a MESMA cobrança; o cliente passa a ver o Pix dela", async ({ browser }) => {
    const { ctx, page } = await staff(browser, "admin");
    await page.goto(`/admin/pedidos/${P.orderId}`);
    await page.getByRole("button", { name: "Verificar situação no Mercado Pago" }).click();
    await expect(page.locator(`[data-payment-creation="created"]`)).toHaveCount(1);
    await expect(page.locator(`[data-payment-creation="created"]`)).toContainText("Aguardando");
    await expect(page.getByRole("button", { name: "Verificar situação no Mercado Pago" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancelar pedido" })).toBeVisible();                  // resultado conhecido: pode cancelar
    await page.screenshot({ path: `${SHOTS}/pedido-cobranca-conciliada-1280.png`, fullPage: true });
    await ctx.close();
    const c = await fabio(browser);
    await c.page.goto(`/pedido/${P.orderId}`);
    const b = box(c.page);
    await expect(b.getByText("Aguardando pagamento")).toBeVisible();
    await expect(b.getByText(/^00020126FIXTURE-TESTE-fx-mp-/)).toBeVisible();                              // o Pix da cobrança criada
    await expect(b.getByText("Estamos confirmando seu pagamento.")).toHaveCount(0);
    await c.page.screenshot({ path: `${SHOTS}/cliente-pix-apos-conciliar-1280.png`, fullPage: true });
    await c.ctx.close();
  });

  test("cliente: 'Verificar agora' consulta e converge sem gerar outra cobrança", async ({ browser }) => {
    const Q = probe();
    const { ctx, page } = await fabio(browser);
    await page.goto(`/pedido/${Q.orderId}`);
    await box(page).getByRole("button", { name: "Verificar agora" }).click();
    await expect(box(page).getByText(/^00020126FIXTURE-TESTE-fx-mp-/)).toBeVisible();
    await expect(box(page).getByText("Aguardando pagamento")).toBeVisible();
    await ctx.close();
  });
});
