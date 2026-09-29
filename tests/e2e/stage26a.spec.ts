import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * Etapa 26A.2 — ATENDIMENTO CONVERSACIONAL + PRIORIDADE. Alvo: prévia `_test` (next start) preparada por prepare-stage25 +
 * prepare-stage26 (+ `--26a`). Prova a CONVERSA de ida e volta (cliente → equipe → cliente → equipe), a prioridade
 * calculada visível e explicada, a manipulação de prioridade recusada pela rota e a elevação manual pela tela.
 */
const FABIO = "fabio.teste@exemplo.com";
const SHOTS = "test-results/stage26A/e2e"; mkdirSync(SHOTS, { recursive: true });
const WIDTHS = [1440, 1280, 768, 390, 320];
const pageErrors: string[] = [];
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); pageErrors.length = 0; });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width), `overflow em ${page.url()}`).toBe(true);
async function shots(page: Page, name: string) {
  for (const w of WIDTHS) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await page.screenshot({ path: `${SHOTS}/${name}-${w}.png`, fullPage: true }); }
  await page.setViewportSize({ width: 1280, height: 900 });
}
const run = (arg: string) => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage26.ts", arg],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as Record<string, string>;
function watch(page: Page) {
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("dialog", (d) => { pageErrors.push(`${page.url()} :: DIÁLOGO INESPERADO ${d.message()}`); void d.dismiss(); });
}
async function customer(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await page.goto("/entrar"); await page.getByLabel("E-mail").fill(FABIO); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[FABIO]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
  return { ctx, page };
}
async function admin(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await page.goto("/admin/login"); await page.getByLabel(/e-mail/i).fill(E2E_STAFF.admin.email); await page.getByLabel(/senha/i).fill(E2E_STAFF.admin.password);
  await page.getByRole("button", { name: /entrar/i }).click(); await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
  return { ctx, page };
}

test.describe.serial("26A.2 — conversa de ida e volta", () => {
  let number = "";
  const T = Date.now();
  test("CLIENTE abre conversa: Minha Conta → Atendimento → Nova conversa → Reclamação → Entrega → pedido → mensagem → enviar", async ({ browser }) => {
    const { ctx, page } = await customer(browser);
    await page.getByRole("navigation", { name: "Minha conta" }).getByRole("link", { name: /Atendimento/ }).click();
    await expect(page.getByText("Converse com a Infinity")).toBeVisible();
    await page.getByRole("link", { name: "Nova conversa" }).first().click();
    await expect(page.getByText("Este é um canal de conversa com a equipe Infinity")).toBeVisible();
    await page.getByRole("radio", { name: /Reclamação/ }).check();
    await page.getByRole("radio", { name: "Entrega" }).check();
    const sel = page.getByLabel(/Pedido relacionado/);
    await sel.selectOption((await sel.locator("option").nth(1).getAttribute("value"))!);
    await page.getByLabel("Sua mensagem").fill(`Reclamação E2E 26A ${T}: a entrega atrasou e não recebi aviso.`);
    await shots(page, "cliente-nova-conversa");
    await page.getByRole("button", { name: "Enviar mensagem" }).click();
    await page.waitForURL(/\/minha-conta\/suporte\/\d+\?enviado=1/);
    number = /suporte\/(\d+)/.exec(page.url())![1];
    await expect(page.getByText("Aguardando resposta da Infinity").first()).toBeVisible();
    await expect(page.getByText("Reclamação").first()).toBeVisible();
    await ctx.close();
  });
  test("ADMIN vê na fila 'Precisa responder' com prioridade CALCULADA e motivo; responde → vai para 'Aguardando cliente'", async ({ browser }) => {
    const { ctx, page } = await admin(browser);
    await page.goto("/admin/atendimento");
    const card = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(`#${number} ·`) }) });
    await expect(card.getByText("Prioridade atenção")).toBeVisible();                                // reclamação = base maior, mas nunca nasce Alta/Urgente
    await expect(card.getByText(/Por quê:.*reclamação/)).toBeVisible();
    await expect(card.getByText("Reclamação", { exact: true })).toBeVisible();
    await shots(page, "admin-fila");
    await card.getByRole("link", { name: new RegExp(`#${number} ·`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(`#${number}`) })).toBeVisible();
    await expect(page.getByText("Precisa responder").first()).toBeVisible();
    await page.getByText("Ver motivo").click();
    await expect(page.getByText("O texto da mensagem nunca muda a prioridade.")).toBeVisible();
    await shots(page, "admin-conversa");
    await page.getByLabel(/Resposta ao cliente/).fill(`Olá! Sentimos pelo atraso — verificamos com a transportadora. (E2E ${T})`);
    await page.getByRole("button", { name: "Enviar resposta" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Resposta enviada" })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Aguardando cliente").first()).toBeVisible();                     // status automático ao responder
    await ctx.close();
  });
  test("CLIENTE vê a resposta ('Equipe Infinity', 'Aguardando sua resposta') e responde de novo", async ({ browser }) => {
    const { ctx, page } = await customer(browser);
    await page.goto("/minha-conta/suporte");
    await expect(page.locator(`a[href="/minha-conta/suporte/${number}"]`).getByText("Nova resposta")).toBeVisible();
    await page.goto(`/minha-conta/suporte/${number}`);
    const thread = page.getByRole("list", { name: "Mensagens do atendimento" });
    await expect(thread.getByText("Equipe Infinity")).toBeVisible();
    await expect(thread.getByText(`verificamos com a transportadora. (E2E ${T})`)).toBeVisible();
    await expect(page.getByText("Aguardando sua resposta").first()).toBeVisible();
    await page.getByLabel("Sua mensagem").fill(`Obrigado! Fico no aguardo do novo prazo. (E2E ${T})`);
    await page.getByRole("button", { name: "Enviar mensagem" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Mensagem enviada" })).toBeVisible();
    await expect(page.getByText("Aguardando resposta da Infinity").first()).toBeVisible();
    await shots(page, "cliente-conversa");
    await ctx.close();
  });
  test("ADMIN vê a conversa voltar para 'Precisa responder' (relógio recomeçou)", async ({ browser }) => {
    const { ctx, page } = await admin(browser);
    await page.goto("/admin/atendimento?status=waiting_staff");
    const card = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(`#${number} ·`) }) });
    await expect(card).toBeVisible();
    await expect(card.getByText(/há (menos de 1 min|\d+ min)/)).toBeVisible();
    await expect(card.getByText("Nova mensagem")).toBeVisible();
    await ctx.close();
  });
});

test.describe("26A.2 — prioridade: cenários e segurança", () => {
  test("fila mostra Urgente (espera) antes de Alta; elevação manual explica quem/por quê; cliente não manipula pela rota", async ({ browser }) => {
    const S = run("--26a");
    const { ctx, page } = await admin(browser);
    await page.goto("/admin/atendimento");
    const cardOf = (n: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(`#${n} ·`) }) });
    await expect(cardOf(S.U).getByText("Prioridade urgente")).toBeVisible();
    await expect(cardOf(S.W).getByText("Prioridade alta")).toBeVisible();
    const order = await page.getByRole("list", { name: "Conversas" }).getByRole("link").allTextContents();
    const pos = (n: string) => order.findIndex((t) => t.startsWith(`#${n} ·`));
    expect(pos(S.U)).toBe(0);                                                                          // urgente abre a fila
    expect(pos(S.U)).toBeLessThan(pos(S.W));
    await page.goto("/admin/atendimento?status=waiting_staff&categoria=product");
    await expect(cardOf(S.Q).getByText("Prioridade normal")).toBeVisible();
    await page.goto(`/admin/atendimento/${S.M}`);
    await expect(page.getByText(/Elevada para Alta/)).toBeVisible();
    await expect(page.getByText(/Motivo: Cliente empresa com compra grande/)).toBeVisible();
    await shots(page, "admin-elevada");
    await ctx.close();
    const c = await customer(browser);
    const origin = new URL(c.page.url()).origin;
    const tentativas: Record<string, string>[] = [{ priority: "urgent" }, { priorityOverride: "urgent" }, { waitingSince: "2020-01-01T00:00:00Z" }, { intent: "urgent" }];
    for (const extra of tentativas) {
      const res = await c.page.request.post("/api/suporte", { headers: { origin }, failOnStatusCode: false,
        multipart: { action: "create", intent: "question", category: "other", message: "tentando furar a fila", createKey: crypto.randomUUID(), ...extra } });
      expect(res.status(), JSON.stringify(extra)).toBe(400);
    }
    await c.ctx.close();
  });
});
