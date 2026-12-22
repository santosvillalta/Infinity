import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * Etapa 25 — logística e pós-venda operacional. Alvo: prévia `_test` preparada por scripts/e2e/prepare-stage25.ts, servidor
 * com LOGISTICS_PROVIDER_MODE=fixture e PAYMENT_GATEWAY_MODE=fixture (adapters de TESTE). Cenários localizados pelo MAPA
 * gravado pela fixture (`--json`), nunca por "primeiro card"; o fluxo operacional usa um cenário NOVO (`--fresh`) por rodada.
 * O processo do Playwright precisa das mesmas variáveis (DATABASE_URL da prévia etc.) para chamar a fixture.
 */
const FABIO = "fabio.teste@exemplo.com";
const SHOTS = "test-results/stage25"; mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const pageErrors: string[] = [];
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); pageErrors.length = 0; });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);

const fixture = (arg: string) => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage25.ts", arg],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as Record<string, string>;
let S: Record<string, string> = {};
test.beforeAll(() => { S = fixture("--json"); expect(S?.A, "rode scripts/e2e/prepare-stage25.ts antes").toBeTruthy(); });

function watch(page: Page) {
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|cannot contain a nested|cannot be a child|unique "key"/.test(m.text())) pageErrors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
}
async function customer(browser: Browser, email: string, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[email as keyof typeof E2E_ACCOUNTS]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
  return { ctx, page };
}
async function admin(page: Page) {
  watch(page);
  await staffLogin(page, E2E_STAFF.admin);                      // B1: senha + código do aplicativo (admin de teste com 2FA)
}
/** Ação sensível do painel: abre, confirma "Entendi", envia. */
async function ops(page: Page, title: RegExp | string, fill?: (form: ReturnType<Page["locator"]>) => Promise<void>) {
  const box = page.locator("details").filter({ has: page.locator("summary", { hasText: title }) }).first();
  if (!(await box.evaluate((d) => (d as HTMLDetailsElement).open))) await box.locator("summary").click();   // alguns já nascem abertos
  const form = box.locator("form");
  if (fill) await fill(form);
  const submit = form.locator('button[type="submit"]');
  await expect(submit).toBeDisabled();                                                            // sem confirmação não envia
  await form.getByLabel("Entendi o que vai mudar").check();
  // 26A.5: ação IRREVERSÍVEL (estorno, cancelamento) exige a 2ª confirmação — sem ela o botão continua travado
  const irrev = form.getByLabel("Sei que esta ação NÃO pode ser desfeita");
  if (await irrev.count()) { await expect(submit).toBeDisabled(); await irrev.check(); }
  await fillStepUp(page);                                       // B1: estorno/cancelamento pedem o código do aplicativo (se o campo estiver na tela)
  await submit.click();
}

test.describe("Etapa 25 — cliente", () => {
  test("rastreio real com eventos; sem provider/falha: só o código, nada inventado, nada técnico", async ({ browser }) => {
    const { ctx, page } = await customer(browser, FABIO);
    await page.goto(`/minha-conta/pedidos/${S.A}`);
    const ev = page.getByRole("list", { name: "Eventos da transportadora" });
    await expect(ev).toContainText("Saiu para entrega"); await expect(ev).toContainText("Postado");
    await expect(page.getByText(/Última atualização da transportadora/)).toBeVisible();
    for (const w of [1440, 1280, 768, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `cliente-rastreio-${w}`); }
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const n of [S.M, S.N]) {
      await page.goto(`/minha-conta/pedidos/${n}`);
      await expect(page.getByText(new RegExp(`TESTE${n}BR|FX${n}FALHABR`))).toBeVisible();
      await expect(page.getByRole("list", { name: "Eventos da transportadora" })).toHaveCount(0);
      await expect(page.getByText(/unsupported|unavailable|timeout|indisponível na última|Resposta inválida|not_configured/i)).toHaveCount(0);   // (o CÓDIGO pode conter "FALHA": é o código real)
      await expect(page.getByText(/Em trânsito|Chega em|previsão/i)).toHaveCount(0);
    }
    await ctx.close();
  });

  test("devolução: etapas reais, o que depende do cliente, etiqueta privada, recebimento parcial, reembolso real", async ({ browser }) => {
    const { ctx, page } = await customer(browser, FABIO);
    await page.goto(`/minha-conta/pedidos/${S.D}`);
    await expect(page.getByTestId("devolucao-destaque")).toContainText("depende de você");
    await expect(page.getByRole("link", { name: "Baixar etiqueta de devolução" })).toHaveCount(0);   // sem etiqueta real → sem botão
    await shot(page, "cliente-devolucao-autorizada-1280");
    await page.goto(`/minha-conta/pedidos/${S.E}`);
    const label = page.getByRole("link", { name: "Baixar etiqueta de devolução" });
    const res = await page.request.get((await label.getAttribute("href"))!);
    expect(res.status()).toBe(200); expect(res.headers()["content-type"]).toBe("application/pdf");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(JSON.stringify(res.headers())).not.toMatch(/returns\/|storage\/|[A-Za-z]:\\\\/);          // nenhuma chave/caminho interno
    for (const w of [1440, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `cliente-etiqueta-${w}`); }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/minha-conta/pedidos/${S.F}`);
    await expect(page.getByRole("list", { name: "Eventos do envio da devolução" })).toContainText("Em trânsito");
    await page.goto(`/minha-conta/pedidos/${S.H}`);
    await expect(page.getByTestId("devolucao")).toContainText("recebido: 2 pacotes");
    await expect(page.getByTestId("devolucao")).not.toContainText(/quarentena|estoque|danificad|nota interna/i);
    await page.goto(`/minha-conta/pedidos/${S.K}`);
    await expect(page.getByRole("list", { name: "Reembolso" }).first()).toContainText("Reembolso em andamento");
    await page.goto(`/minha-conta/pedidos/${S.L}`);
    await expect(page.getByRole("list", { name: "Reembolso" }).first()).toContainText("Reembolso concluído");
    for (const w of [1440, 1280, 768, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `cliente-devolucao-concluida-${w}`); }
    await ctx.close();
  });

  test("fotos: cliente anexa na PRÓPRIA devolução; outra conta não vê pedido, etiqueta nem foto (IDOR)", async ({ browser }) => {
    // cenário NOVO por rodada: o limite REAL de fotos por solicitação (6) não pode ser esgotado por rodadas acumuladas
    const fresh = fixture("--fresh");
    const { ctx, page } = await customer(browser, FABIO);
    await page.goto(`/minha-conta/pedidos/${fresh.returnOrder}`); await page.waitForLoadState("networkidle");
    // imagem VÁLIDA gerada pelo próprio navegador (o upload comprime via canvas antes de enviar)
    const png = Buffer.from(await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 40; c.height = 30; const x = c.getContext("2d")!; x.fillStyle = "#c33"; x.fillRect(0, 0, 40, 30); return c.toDataURL("image/png").split(",")[1]; }), "base64");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "defeito.png", mimeType: "image/png", buffer: png });
    await expect(page.getByText(/\b1 foto enviada\./)).toBeVisible({ timeout: 20_000 });   // L4: 1 foto → singular (antes "foto(s) enviada(s)")
    const photo = page.getByRole("list", { name: "Fotos enviadas" }).locator("a").first();
    const photoHref = (await photo.getAttribute("href"))!;
    await page.goto(`/minha-conta/pedidos/${S.E}`);
    const labelHref = (await page.getByRole("link", { name: "Baixar etiqueta de devolução" }).getAttribute("href"))!;
    await ctx.close();
    const other = await customer(browser, "elisa.teste@exemplo.com");
    for (const n of [S.D, S.E, S.L, fresh.returnOrder]) { await other.page.goto(`/minha-conta/pedidos/${n}`); await expect(other.page.getByRole("heading", { name: "Não foi possível acessar este pedido." })).toBeVisible(); }
    expect((await other.page.request.get(labelHref)).status()).toBe(404);
    expect((await other.page.request.get(photoHref)).status()).toBe(404);
    await other.ctx.close();
  });
});

test.describe("Etapa 25 — painel", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });
  test("fila: 'precisa de ação' e devoluções; hold de expedição explicado no pedido; executar cancelamento com estorno de teste", async ({ page }) => {
    test.setTimeout(180_000);
    const fresh = fixture("--fresh");
    await admin(page);
    await page.goto("/admin/pos-venda?status=acao");
    await expect(page.getByRole("heading", { name: "Cancelamentos e devoluções" })).toBeVisible();
    await expect(page.getByText("Precisa de ação").first()).toBeVisible();
    await shot(page, "admin-fila-acao-1440");
    await page.goto(`/admin/pedidos/${fresh.cancelOrderId}`);
    await expect(page.getByText(/Resolva a solicitação antes de registrar a expedição/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Salvar expedição" })).toHaveCount(0);
    await page.goto(`/admin/pos-venda/${fresh.cancelRequestId}`);
    await expect(page.getByText(/Expedição BLOQUEADA/)).toBeVisible();
    await page.getByRole("button", { name: "Aprovar solicitação" }).click();
    await expect(page.getByText(/Situação alterada para “Aprovada”/)).toBeVisible();
    await ops(page, /Cancelar com estorno total/);
    await expect(page.getByText(/Estorno de R\$\s[\d.,]+ concluído; pedido estornado/)).toBeVisible();
    await shot(page, "admin-cancelamento-executado-1440");
  });

  test("devolução ponta a ponta: autorizar → envio manual → receber (divergência) → inspecionar → reembolsar; CSRF", async ({ page }) => {
    test.setTimeout(240_000);
    const fresh = fixture("--fresh");
    await admin(page);
    await page.goto(`/admin/pos-venda/${fresh.returnRequestId}`);
    // captura a chamada REAL de uma Server Action para o teste de CSRF
    let action: { headers: Record<string, string>; body: string } | null = null;
    await page.route(`**/admin/pos-venda/${fresh.returnRequestId}`, async (route) => { const r = route.request(); if (r.method() === "POST" && r.headers()["next-action"] && !action) action = { headers: r.headers(), body: r.postData() ?? "" }; await route.continue(); });
    await ops(page, "Criar processo de devolução");
    await expect(page.getByText("Devolução autorizada. O cliente foi avisado por e-mail.")).toBeVisible();
    expect(action).not.toBeNull();
    const forged = await page.request.post(`/admin/pos-venda/${fresh.returnRequestId}`, { headers: { ...action!.headers, origin: "http://site-malicioso.example" }, data: action!.body, failOnStatusCode: false, maxRedirects: 0 });
    expect(forged.status()).toBeGreaterThanOrEqual(400);
    await ops(page, "Registrar envio manual", async (f) => { await f.getByLabel("Transportadora", { exact: true }).fill("Correios (teste)"); await f.getByLabel("Código de rastreio (opcional)").fill(`REVE2E${fresh.returnOrder}BR`); });
    await expect(page.getByText("Envio de devolução registrado.")).toBeVisible();
    await ops(page, "Registrar recebimento", async (f) => { await f.locator('input[type="number"]').first().fill("2"); });
    await expect(page.getByText(/Recebimento registrado\. Estoque e reembolso NÃO foram alterados/)).toBeVisible();
    await expect(page.getByText("faltam 1")).toBeVisible();
    await shot(page, "admin-devolucao-recebida-1440");
    await ops(page, /Inspecionar:/, async (f) => { await f.getByLabel("Voltar ao estoque vendável").fill("1"); await f.getByLabel("Danificado / não vendável").fill("1"); });
    await expect(page.getByText("Inspeção registrada e estoque vendável atualizado.")).toBeVisible();
    await expect(page.getByText("Inspeção concluída").first()).toBeVisible();
    await ops(page, "Reembolsar devolução");
    await expect(page.getByText(/Estorno de R\$\s[\d.,]+ concluído\./)).toBeVisible();
    await shot(page, "admin-devolucao-reembolsada-1440");
    for (const w of [768, 390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await shot(page, `admin-devolucao-${w}`); }
  });
});
