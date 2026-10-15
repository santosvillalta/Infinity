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

  test("exceções: pago SEM estoque bloqueia a expedição e pede ação; pago em pedido CANCELADO fica visível; cliente sem promessa de envio", async ({ browser }) => {
    const X = JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage25.ts", "--exception-probe"],
      { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as { stock: { orderId: string; orderNumber: string }; cancelled: { orderId: string; orderNumber: string } };
    // cliente: "em análise", nunca "já vamos preparar o envio" (desktop e celular)
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      const c = await fabio(browser, viewport);
      await c.page.goto(`/pedido/${X.stock.orderId}`);
      await expect(box(c.page).locator("[data-payment-state='stock-review']")).toContainText("Estamos verificando a disponibilidade de um item");
      await expect(box(c.page).getByText(/Já vamos preparar o envio/)).toHaveCount(0);
      await c.page.goto(`/minha-conta/pedidos/${X.stock.orderNumber}`);
      await expect(c.page.getByText("Pagamento recebido — em análise").first()).toBeVisible();
      await c.page.goto(`/pedido/${X.cancelled.orderId}`);
      await expect(c.page.locator("[data-payment-state='paid-on-cancelled']")).toContainText("Recebemos um pagamento para este pedido");
      expect(await c.page.content()).not.toMatch(/paid_without_stock|paid_on_cancelled_order|payment_exceptions/);   // nada interno
      await noOverflow(c.page);
      await c.page.screenshot({ path: `${SHOTS}/cliente-excecoes-${viewport.width}.png`, fullPage: true });
      await c.ctx.close();
    }
    const { ctx, page } = await staff(browser, "admin");
    await page.goto("/admin/pedidos");
    // o aviso da lista (o mesmo número também aparece na dica do contador do menu)
    await expect(page.getByText(/pagamento\(s\) recebido\(s\) que exigem ação — não prepare nem envie/)).toBeVisible();
    await page.getByRole("link", { name: "Abrir pedidos que exigem ação" }).click();
    await expect(page).toHaveURL(/pagamento=excecao/);
    await expect(page.getByRole("link", { name: new RegExp(`^#?${X.stock.orderNumber}$`) }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`^#?${X.cancelled.orderNumber}$`) }).first()).toBeVisible();
    // pago sem estoque: bloco de ação, sem "preparar"/"expedir"
    await page.goto(`/admin/pedidos/${X.stock.orderId}`);
    const ex = page.locator("[data-payment-exception='paid_without_stock']");
    await expect(ex).toContainText("Pagamento recebido sem estoque disponível");
    // a lista dos itens que faltam (o painel de impacto das ações também é uma lista, dentro do mesmo bloco)
    await expect(ex.getByRole("list", { name: "Itens sem estoque" }).getByRole("listitem")).toContainText("PIX-P39-OUT");
    await expect(page.getByRole("button", { name: "Marcar em preparação" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Salvar expedição" })).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/pedido-pago-sem-estoque-1280.png`, fullPage: true });
    // o estoque voltou (fixture): "Alocar estoque agora" resolve e libera a operação
    await ex.getByRole("button", { name: "Alocar estoque agora" }).click();
    await expect(page.locator("[data-payment-exception='paid_without_stock']")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Marcar em preparação" })).toBeVisible();
    // pago em pedido cancelado: continua cancelado; "Registrar ciência" (revisão do PR #4) NÃO encerra a pendência — só a
    // devolução verificada no Mercado Pago encerra
    await page.goto(`/admin/pedidos/${X.cancelled.orderId}`);
    const exc = page.locator("[data-payment-exception='paid_on_cancelled_order']");
    await expect(exc).toContainText("Pagamento recebido em pedido cancelado");
    await expect(exc.getByRole("button", { name: "Verificar devolução no Mercado Pago" })).toBeVisible();
    await expect(exc.getByRole("button", { name: "Registrar decisão" })).toHaveCount(0);
    await exc.getByLabel(/Ciência/).fill("Cliente avisado; devolução combinada por telefone (teste)");
    page.once("dialog", (d) => d.accept());
    await exc.getByRole("button", { name: "Registrar ciência" }).click();
    await expect(page.getByText(/Ciência registrada\. A pendência continua aberta/)).toBeVisible();
    await expect(page.locator("[data-payment-exception='paid_on_cancelled_order']")).toBeVisible();   // continua aberta
    await page.screenshot({ path: `${SHOTS}/pedido-pago-cancelado-1280.png`, fullPage: true });
    await ctx.close();
    const m = await staff(browser, "admin", { width: 390, height: 844 });
    await m.page.goto(`/admin/pedidos/${X.cancelled.orderId}`);
    await expect(m.page.locator("[data-payment-exception='paid_on_cancelled_order']")).toBeVisible();
    await noOverflow(m.page);
    await m.page.screenshot({ path: `${SHOTS}/pedido-pago-cancelado-390.png`, fullPage: true });
    await m.ctx.close();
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
