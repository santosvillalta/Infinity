import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * 26C.3 — estorno com resultado NÃO confirmado (R-03). Gateway de TESTE (PAYMENT_GATEWAY_MODE=fixture): estorno de R$ 0,17
 * é EXECUTADO e a resposta se perde (timeout) — pelo MESMO serviço real do painel. Prova na tela: nunca aparece como
 * "falhou" nem "concluído"; valor reservado; nenhum estorno duplicado oferecido; Atendimento não verifica/estorna; a ação
 * "Verificar situação no Mercado Pago" só CONSULTA (R-38: sem o id do estorno nada é atribuído por valor — continua reservado);
 * o cliente vê "em processamento" até a confirmação.
 */
const FABIO = "fabio.teste@exemplo.com";
const SHOTS = "test-results/stage26c3"; mkdirSync(SHOTS, { recursive: true });
const pageErrors: string[] = [];
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); pageErrors.length = 0; });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
const probe = () => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage25.ts", "--refund-probe"],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as { orderId: string; orderNumber: string };

function watch(page: Page) {
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|cannot contain a nested|cannot be a child|unique "key"/.test(m.text())) pageErrors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
}
async function staff(browser: Browser, who: "admin" | "atendimento", viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await staffLogin(page, E2E_STAFF[who]);                       // B1: senha + código do aplicativo (admin de teste com 2FA)
  return { ctx, page };
}

test.describe.serial("26C.3 — estorno com resultado não confirmado", () => {
  let P: { orderId: string; orderNumber: string };
  test.beforeAll(() => { P = probe(); });

  test("resposta perdida: 'resultado ainda não confirmado', valor reservado, sem estorno duplicado, indicador no painel", async ({ browser }) => {
    const { ctx, page } = await staff(browser, "admin");
    await page.goto(`/admin/pedidos/${P.orderId}`);
    const disponivel = async () => (/disponível: R\$\s?([\d.,]+)/.exec(await page.locator("main").innerText())?.[1] ?? "");
    const antes = await disponivel();
    expect(antes).not.toBe("");
    await page.getByLabel("Valor parcial").fill("0,17");
    await fillStepUp(page);                                             // B1: estorno pede o código do aplicativo
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Estornar", exact: true }).click();
    await expect(page.getByText(/O Mercado Pago não confirmou o resultado do estorno/)).toBeVisible();
    const item = page.locator('[data-refund-status="unknown"]');
    await expect(item).toHaveCount(1);
    await expect(item.getByText("Resultado ainda não confirmado")).toBeVisible();
    await expect(item.getByText("Não faça outro estorno.")).toBeVisible();
    await expect(item.getByText(/não respondeu a tempo/)).toBeVisible();                                     // motivo humano, sem payload
    await expect(item.getByRole("button", { name: "Verificar situação no Mercado Pago" })).toBeVisible();
    await expect(page.getByText(/Falhou|Não executado/)).toHaveCount(0);                                    // UNKNOWN nunca vira "falhou"
    await expect(page.getByText(/R\$\s?0,17 em estorno sem resultado confirmado/)).toBeVisible();
    // valor reservado: o disponível caiu exatamente R$ 0,17
    const toCents = (v: string) => Math.round(Number(v.replace(/\./g, "").replace(",", ".")) * 100);
    expect(toCents(await disponivel())).toBe(toCents(antes) - 17);
    await page.screenshot({ path: `${SHOTS}/pedido-estorno-nao-confirmado-1280.png`, fullPage: true });
    // indicador: lista de pedidos avisa e filtra
    await page.goto("/admin/pedidos");
    await expect(page.getByText(/\b\d+ estornos? com resultado ainda não confirmado/)).toBeVisible();   // L4: plural certo (antes "estorno(s)")
    await page.getByRole("link", { name: "Ver pedidos" }).click();
    await expect(page).toHaveURL(/estorno=sem_confirmacao/);
    await expect(page.getByRole("link", { name: new RegExp(`^#?${P.orderNumber}$`) }).first()).toBeVisible();
    await ctx.close();
    // celular: nada escondido, sem estouro
    const m = await staff(browser, "admin", { width: 390, height: 844 });
    await m.page.goto(`/admin/pedidos/${P.orderId}`);
    await expect(m.page.locator('[data-refund-status="unknown"]').getByRole("button", { name: "Verificar situação no Mercado Pago" })).toBeVisible();
    await noOverflow(m.page);
    await m.page.screenshot({ path: `${SHOTS}/pedido-estorno-nao-confirmado-390.png`, fullPage: true });
    await m.ctx.close();
  });

  test("cliente vê 'em processamento' — nunca 'concluído' — enquanto não há confirmação", async ({ browser }) => {
    const ctx = await browser.newContext({ locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(FABIO); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[FABIO]);
    await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
    await page.goto(`/minha-conta/pedidos/${P.orderNumber}`);
    const r = page.getByRole("list", { name: "Reembolso" });
    await expect(r.getByText(/Reembolso em processamento/)).toBeVisible();
    await expect(r.getByText(/concluído|estornado/i)).toHaveCount(0);
    expect(await page.content()).not.toMatch(/timeout|failure_code|provider|Mercado Pago não confirmou/i);   // nada interno
    await ctx.close();
  });

  test("Atendimento não executa nem verifica estorno (a ação não aparece)", async ({ browser }) => {
    const { ctx, page } = await staff(browser, "atendimento");
    await page.goto(`/admin/pedidos/${P.orderId}`);
    await expect(page.locator('[data-refund-status="unknown"]').getByText("Resultado ainda não confirmado")).toBeVisible();
    await expect(page.getByRole("button", { name: "Verificar situação no Mercado Pago" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Estornar", exact: true })).toHaveCount(0);
    await ctx.close();
  });

  // R-38: o gateway de teste EXECUTOU os R$ 0,17 e perdeu a resposta — sem o id do estorno, a consulta não prova que o estorno
  // listado é este: continua reservado, nunca "concluído" por coincidência de valor, e nenhum estorno novo é criado
  test("'Verificar situação no Mercado Pago' só consulta: sem prova de identidade continua reservado, sem novo estorno", async ({ browser }) => {
    const { ctx, page } = await staff(browser, "admin");
    await page.goto(`/admin/pedidos/${P.orderId}`);
    await page.locator('[data-refund-status="unknown"]').getByRole("button", { name: "Verificar situação no Mercado Pago" }).click();
    await expect(page.getByText(/a resposta do pedido de estorno se perdeu/)).toBeVisible();
    await expect(page.locator('[data-refund-status="unknown"]')).toHaveCount(1);                            // o MESMO estorno, ainda reservado
    await expect(page.locator('[data-refund-status="succeeded"]')).toHaveCount(0);
    await expect(page.getByText(/R\$\s?0,17 em estorno sem resultado confirmado/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/pedido-estorno-identidade-nao-comprovada-1280.png`, fullPage: true });
    await ctx.close();
  });
});
