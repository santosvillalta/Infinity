import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * Checkout Pro LIGADO (suíte `checkout-pro`: servidor próprio, homologação, gateway de TESTE `CHECKOUT_PRO_GATEWAY_MODE=fixture`).
 * Jornada do cliente em desktop e celular: "Pagar com Mercado Pago" → navegação para o link do Mercado Pago (host REAL,
 * interceptado aqui: página controlada, nada sai da máquina) → o comprador "paga" (fixture) → retorno ao site com
 * `status=approved` na URL enquanto a cobrança ainda está PENDENTE (a página NÃO confirma) → aprovação real → "Verificar agora"
 * confirma UMA vez. Sessão incerta (criação com resposta perdida): nenhuma nova tentativa oferecida, nenhum POST novo. Painel:
 * sessão e cobrança visíveis. Capturas em `<artefatos>/screens` (evidência visual; não versionadas).
 */
const FABIO = "fabio.teste@exemplo.com";
const SHOTS = path.join(process.env.E2E_ARTIFACTS_DIR ?? "e2e-artifacts/checkout-pro", "screens"); mkdirSync(SHOTS, { recursive: true });
const MP = "https://www.mercadopago.com.br";
const pageErrors: string[] = [];
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); pageErrors.length = 0; });

const fx = <T,>(...args: string[]) => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-checkout-pro.ts", ...args],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as T;
type State = { orderStatus: string; payments: { externalId: string; status: string; checkoutSessionId: string | null }[]; sessions: { state: string; preferenceId: string | null }[]; createCalls: number };
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
function watch(page: Page) {
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|cannot contain a nested|cannot be a child|unique "key"/.test(m.text())) pageErrors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
}
async function fabio(browser: Browser, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  // o "Mercado Pago": navegação interceptada — página controlada, sem rede externa
  await ctx.route(`${MP}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8",
    body: `<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width"><title>Mercado Pago (simulado)</title><body style="font-family:sans-serif;padding:24px"><h1>Mercado Pago — página SIMULADA do teste</h1><p id="pref">${new URL(route.request().url()).searchParams.get("pref_id")}</p></body></html>` }));
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(FABIO); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[FABIO]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
  return { ctx, page };
}
async function admin(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill(E2E_STAFF.admin.email); await page.getByLabel(/senha/i).fill(E2E_STAFF.admin.password);
  await page.getByRole("button", { name: /entrar/i }).click(); await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
  return { ctx, page };
}
const box = (page: Page) => page.locator("section[aria-labelledby='pagamento-t']");

test.describe.serial("Checkout Pro ligado — jornada do cliente e painel", () => {
  const paidOrders: string[] = [];

  for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
    test(`${label}: pagar → Mercado Pago (destino controlado) → retorno 'approved' com cobrança PENDENTE não confirma → aprovação real confirma UMA vez`, async ({ browser }) => {
      const o = fx<{ orderId: string; orderNumber: string }>("--order");
      const { ctx, page } = await fabio(browser, viewport);
      await page.goto(`/pedido/${o.orderId}`);
      const b = box(page);
      await expect(b).toHaveAttribute("data-payment-state", "checkout-pro-new");
      await expect(b.getByText(/cartão de crédito \(à vista ou parcelado\) ou Pix, conforme disponível/)).toBeVisible();
      await expect(b.getByText(/boleto/i)).toHaveCount(0);
      await noOverflow(page);
      await page.screenshot({ path: `${SHOTS}/cliente-pagar-${label}.png`, fullPage: true });

      // 1) abre o checkout: navegação para o link do Mercado Pago (host real, interceptado)
      await b.getByRole("button", { name: /Pagar R\$.*com Mercado Pago/ }).click();
      await page.waitForURL(new RegExp(`^${MP.replace(/\./g, "\\.")}/checkout/v1/redirect\\?pref_id=`));
      const prefId = new URL(page.url()).searchParams.get("pref_id")!;
      await expect(page.locator("#pref")).toHaveText(prefId);
      await page.screenshot({ path: `${SHOTS}/mercado-pago-simulado-${label}.png` });

      // 2) o comprador gera um Pix (PENDENTE) e volta com status=approved FORJADO na URL: a página não confirma
      const pend = fx<{ chargeId: string }>("--pay", o.orderId, "--status", "pending", "--method", "pix");
      await page.goto(`/pedido/${o.orderId}/retorno-mp?payment_id=${pend.chargeId}&collection_status=approved&status=approved&preference_id=${prefId}&next=https://evil.example.com`);
      await page.waitForURL(new RegExp(`/pedido/${o.orderId}\\?retorno=mp$`));
      await expect(b.getByText(/Você voltou do Mercado Pago/)).toBeVisible();
      // R-89: com o Pix pendente, a página NÃO convida a pagar de novo — sem "Continuar"/"Pagar"; "não pague de novo" + verificar
      await expect(b.getByRole("link", { name: /Continuar no Mercado Pago/ })).toHaveCount(0);
      await expect(b.getByRole("button", { name: /Pagar R\$/ })).toHaveCount(0);
      await expect(b.getByText(/Se você já pagou, não pague de novo/)).toBeVisible();
      await expect(b.getByRole("button", { name: "Verificar agora" })).toBeVisible();
      await expect(page.getByText(/Recebemos seu pagamento/)).toHaveCount(0);
      expect(fx<State>("--state", o.orderId)).toMatchObject({ orderStatus: "awaiting_payment", payments: [{ externalId: pend.chargeId, status: "pending" }] });
      await noOverflow(page);
      await page.screenshot({ path: `${SHOTS}/cliente-retorno-pendente-${label}.png`, fullPage: true });

      // 3) o Pix é aprovado no "Mercado Pago": "Verificar agora" consulta e confirma
      fx("--pay", o.orderId, "--status", "approved", "--method", "pix", "--charge", pend.chargeId);
      await b.getByRole("button", { name: "Verificar agora" }).click();
      await expect(page.getByText(/Recebemos seu pagamento/)).toBeVisible({ timeout: 15_000 });
      // replay do retorno: nada novo
      await page.goto(`/pedido/${o.orderId}/retorno-mp?payment_id=${pend.chargeId}&status=approved&preference_id=${prefId}`);
      await expect(page.getByText(/Recebemos seu pagamento/)).toBeVisible();
      const st = fx<State>("--state", o.orderId);
      expect(st.orderStatus).toBe("paid");
      expect(st.payments).toEqual([expect.objectContaining({ externalId: pend.chargeId, status: "approved" })]);
      expect(st.sessions).toHaveLength(1);
      await noOverflow(page);
      await page.screenshot({ path: `${SHOTS}/cliente-pago-${label}.png`, fullPage: true });
      paidOrders.push(o.orderId);
      await ctx.close();
    });
  }

  test("sessão INCERTA (criação com resposta perdida): sem nova tentativa, sem POST novo — desktop e celular", async ({ browser }) => {
    const o = fx<{ orderId: string }>("--order");
    fx("--create-mode", "exec_timeout");
    try {
      const callsBefore = fx<State>("--state", o.orderId).createCalls;
      for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
        const { ctx, page } = await fabio(browser, viewport);
        await page.goto(`/pedido/${o.orderId}`);
        const b = box(page);
        if (label === "desktop") {
          await b.getByRole("button", { name: /Pagar R\$.*com Mercado Pago/ }).click();
          await expect(b.getByText(/Estamos confirmando/)).toBeVisible({ timeout: 15_000 });
          await page.reload();
        }
        await expect(b).toHaveAttribute("data-payment-state", "checkout-pro-unknown");
        await expect(b.getByText(/Não é preciso pagar de novo/)).toBeVisible();
        await expect(b.getByRole("button", { name: /Pagar R\$/ })).toHaveCount(0);
        await expect(b.getByRole("link", { name: /Continuar no Mercado Pago/ })).toHaveCount(0);
        expect(await page.content()).not.toMatch(/timeout|exec_timeout|external_reference|INFS-/i);
        await noOverflow(page);
        await page.screenshot({ path: `${SHOTS}/cliente-sessao-incerta-${label}.png`, fullPage: true });
        await ctx.close();
      }
      const st = fx<State>("--state", o.orderId);
      expect(st.createCalls).toBe(callsBefore + 1);                                   // UM POST, nunca reenviado
      expect(st.sessions).toEqual([expect.objectContaining({ state: "unknown" })]);
      expect(st.payments).toEqual([]);
    } finally { fx("--create-mode", "ok"); }
  });

  test("painel: sessão do Checkout Pro e cobrança ligada visíveis no pedido (com 'Verificar no Mercado Pago')", async ({ browser }) => {
    expect(paidOrders.length).toBeGreaterThan(0);
    const { ctx, page } = await admin(browser);
    await page.goto(`/admin/pedidos/${paidOrders[0]}`);
    const sec = page.locator("[data-checkout-pro-admin]");
    await expect(sec).toBeVisible();
    await expect(sec.locator("[data-checkout-session-state]")).toHaveCount(1);
    await expect(sec.locator("[data-charge-verdict='linked']")).toHaveCount(1);
    await expect(sec.getByRole("button", { name: "Verificar no Mercado Pago" })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/painel-pedido-checkout-pro.png`, fullPage: true });
    // R-90 (revisão do PR #36, BAIXA-C): pedido JÁ PAGO com a sessão de prazo vencido — a página usa a regra que só orienta
    // cancelar com o pedido aguardando pagamento (nunca "cancele este pedido" num pedido pago)
    fx("--elapse", paidOrders[0]!);
    await page.reload();
    await expect(sec.locator("[data-checkout-session-state='term_elapsed']")).toHaveCount(1);
    await expect(sec).not.toContainText(/cancele este pedido/i);
    await ctx.close();
  });

  for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
    test(`A-5 painel (${label}): estorno 'unknown' sem id do gateway continua reservado; só a análise é registrada, sem liberar o valor`, async ({ browser }) => {
      expect(paidOrders.length).toBeGreaterThan(0);
      if (label === "desktop") fx("--stuck-refund", paidOrders[0]);
      const { ctx, page } = await admin(browser);
      await page.setViewportSize(viewport);
      await page.goto(`/admin/pedidos/${paidOrders[0]}`);
      const entry = page.locator("li[data-refund-status='unknown']");
      await expect(entry).toHaveCount(1);
      await expect(entry.getByText("Não faça outro estorno.")).toBeVisible();
      await expect(entry.getByRole("button", { name: "Verificar situação no Mercado Pago" })).toBeVisible();
      await expect(entry.getByText(/Encerrar como não executado/)).toHaveCount(0);        // a liberação por ausência não existe mais
      await entry.getByText("Registrar análise (não libera o valor)").click();             // abre por clique/toque (sem hover)
      await expect(entry.getByText(/o valor continua reservado: não aparecer na lista ou no painel do Mercado Pago/)).toBeVisible();
      await expect(entry.getByLabel(/Análise/)).toHaveAttribute("required", "");
      await expect(entry.getByLabel(/O que foi conferido/)).toHaveAttribute("required", "");
      await noOverflow(page);
      await entry.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/a5-painel-analise-unknown-${label}.png`, fullPage: true });
      if (label === "celular") {                                                         // registra: a linha continua `unknown`
        await entry.getByLabel(/Análise/).fill("Conferido no painel do Mercado Pago: a devolução não aparece na lista.");
        await entry.getByLabel(/O que foi conferido/).fill("Painel MP (TESTE), E2E");
        await entry.getByRole("button", { name: "Registrar análise" }).click();
        await expect(page.getByText(/Análise registrada na auditoria\. O estorno continua com resultado desconhecido e o valor continua reservado/)).toBeVisible();
        await expect(page.locator("li[data-refund-status='unknown']")).toHaveCount(1);
        await expect(page.locator("li[data-refund-status='failed']")).toHaveCount(0);
      }
      await ctx.close();
    });
  }

  for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
    test(`A-10 painel (${label}): sem estorno pela Infinity; estorno do Mercado Pago listado; motivo opcional`, async ({ browser }) => {
      expect(paidOrders.length).toBeGreaterThan(1);
      const id = paidOrders[1];
      if (label === "desktop") fx("--panel-refund", id, "--cents", "500");
      const { ctx, page } = await admin(browser);
      await page.setViewportSize(viewport);
      await page.goto(`/admin/pedidos/${id}`);
      await expect(page.locator("[data-checkout-pro-refund-notice]")).toContainText("Estorne no painel do Mercado Pago; a Infinity atualiza sozinha.");
      await expect(page.getByRole("button", { name: "Estornar" })).toHaveCount(0);           // nenhum botão de estorno
      const item = page.locator("[data-observed-refund]");
      await expect(item).toHaveCount(1);
      await expect(item).toContainText("Estorno de R$ 5,00 feito no Mercado Pago");
      if (label === "desktop") {
        await item.getByText("Adicionar motivo (opcional)").click();
        await item.getByLabel(/Motivo do estorno/).fill("Cliente pediu desconto pelo atraso; devolvido no painel.");
        await item.getByRole("button", { name: "Salvar motivo" }).click();
        await expect(page.getByText("Motivo do estorno registrado.")).toBeVisible();
      }
      await expect(page.locator("[data-observed-refund]")).toContainText("Motivo: Cliente pediu desconto pelo atraso; devolvido no painel.");
      await noOverflow(page);
      await page.locator("[data-observed-refund]").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/a10-painel-estornos-mp-${label}.png`, fullPage: true });
      await ctx.close();
    });
  }

  test("A-10 pós-venda (desktop e celular): cancelamento aprovado de pedido pago pelo Checkout Pro — só a orientação, sem botão de estorno", async ({ browser }) => {
    expect(paidOrders.length).toBeGreaterThan(1);
    const { requestId } = fx<{ requestId: string }>("--cancel-request", paidOrders[1]);
    const { ctx, page } = await admin(browser);
    for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
      await page.setViewportSize(viewport);
      await page.goto(`/admin/pos-venda/${requestId}`);
      const notice = page.locator("[data-checkout-pro-refund-notice]").first();
      await expect(notice).toContainText("Estorne no painel do Mercado Pago; a Infinity atualiza sozinha.");
      await expect(notice).toContainText("Comportamento simulado em teste — ainda NÃO provado com o Mercado Pago real");
      await expect(page.getByRole("button", { name: /Estornar|Reembolsar|Cancelar com estorno/ })).toHaveCount(0);
      await expect(page.locator("[data-observed-refund]")).toContainText("Estorno de R$ 5,00 feito no Mercado Pago");
      await noOverflow(page);
      await notice.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/a10-posvenda-cancelamento-${label}.png`, fullPage: true });
    }
    await ctx.close();
  });
});

/**
 * A-2 (homologação local): com o Checkout Pro ligado, a etapa "Pagamento" do checkout NÃO oferece Pix/Boleto da cobrança
 * direta — informa que o pagamento é no Mercado Pago depois de finalizar; a revisão diz o mesmo e o pedido abre a caixa do
 * Checkout Pro. Capturas ANTES das verificações (servem de comparação visual também no SHA anterior).
 */
test.describe("A-2 — etapa de pagamento do checkout com o Checkout Pro ligado", () => {
  for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
    test(`${label}: sem Pix/Boleto na etapa de pagamento; revisão e pedido levam ao Mercado Pago`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
      await page.goto("/p/pixel-led-p3-9-outdoor"); await page.waitForLoadState("networkidle");
      await page.getByRole("radio", { name: /^100 unidades/ }).check();
      await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
      await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
      await page.goto("/checkout");
      await page.getByLabel("Nome completo").fill("Cliente A2 E2E"); await page.getByLabel("E-mail").fill(`a2.${label}@exemplo.com`); await page.getByLabel("Telefone / WhatsApp").fill("11999990000");
      await page.getByRole("button", { name: "Continuar" }).click();
      await page.getByLabel("CEP").fill("04567000");
      await expect(page.getByRole("radio", { name: /Envio padrão \(teste\)/ })).toBeVisible();
      await page.getByLabel("Rua / avenida").fill("Rua de Teste"); await page.getByLabel("Número").fill("100");
      await page.getByLabel("Bairro").fill("Centro"); await page.getByLabel("Cidade").fill("São Paulo"); await page.getByLabel("Estado (UF)").fill("SP");
      await page.getByRole("radio", { name: /Envio padrão \(teste\)/ }).check();
      await page.getByRole("button", { name: "Continuar" }).click();
      await expect(page.getByRole("heading", { name: "Pagamento" })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/a2-etapa-pagamento-${label}.png`, fullPage: true });
      await expect(page.getByRole("radiogroup", { name: "Forma de pagamento" })).toHaveCount(0);
      await expect(page.getByText(/boleto/i)).toHaveCount(0);
      await expect(page.locator("[data-payment-mode='checkout-pro']")).toContainText(/Cartão de crédito .* ou Pix, conforme disponível/);
      await noOverflow(page);
      await page.getByRole("button", { name: "Revisar pedido" }).click();
      await expect(page.getByRole("heading", { name: "Revise seu pedido" })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/a2-revisao-${label}.png`, fullPage: true });
      await expect(page.getByText("Mercado Pago (cartão de crédito ou Pix, conforme disponível) — após finalizar")).toBeVisible();
      await page.getByRole("button", { name: "Finalizar pedido" }).click();
      await page.waitForURL(/\/pedido\/[0-9a-f-]{36}$/);                                  // sem `?pagamento=`: nada foi escolhido aqui
      await expect(box(page)).toHaveAttribute("data-payment-state", "checkout-pro-new");
      await page.screenshot({ path: `${SHOTS}/a2-pedido-${label}.png`, fullPage: true });
      await ctx.close();
    });
  }
});
