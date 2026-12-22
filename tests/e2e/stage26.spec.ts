import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ACCOUNTS, E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * Etapa 26 — ATENDIMENTO. Alvo: prévia `_test` preparada por prepare-stage25.ts + prepare-stage26.ts (servidor com
 * EMAIL_TRANSPORT=outbox). Cenários pelo MAPA das fixtures (`--json`); o fluxo do painel usa um atendimento NOVO
 * (`--fresh`). O processo do Playwright precisa das mesmas variáveis (DATABASE_URL da prévia) para chamar as fixtures.
 */
const FABIO = "fabio.teste@exemplo.com"; const ELISA = "elisa.teste@exemplo.com";
const SHOTS = "test-results/stage26"; mkdirSync(SHOTS, { recursive: true });
const WIDTHS = [1440, 1280, 768, 390, 320];
const pageErrors: string[] = [];
test.afterEach(() => { expect(pageErrors, pageErrors.join("\n")).toEqual([]); pageErrors.length = 0; });
const noOverflow = async (page: Page) => expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, page.viewportSize()!.width)).toBe(true);
async function shots(page: Page, name: string) {
  for (const w of WIDTHS) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); await page.screenshot({ path: `${SHOTS}/${name}-${w}.png`, fullPage: true }); }
  await page.setViewportSize({ width: 1280, height: 900 });
}

const run = (script: string, arg: string) => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", script, arg],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as Record<string, string>;
let S: Record<string, string> = {}; let O: Record<string, string> = {};
test.beforeAll(() => { S = run("scripts/e2e/prepare-stage26.ts", "--json"); O = run("scripts/e2e/prepare-stage25.ts", "--json"); expect(S?.A, "rode prepare-stage26.ts antes").toBeTruthy(); });

function watch(page: Page) {
  page.on("pageerror", (e) => pageErrors.push(`${page.url()} :: ${e.message.slice(0, 200)}`));
  page.on("dialog", (d) => { pageErrors.push(`${page.url()} :: DIÁLOGO INESPERADO (XSS?) ${d.message()}`); void d.dismiss(); });
  page.on("console", (m) => { if (m.type() === "error" && /Hydration|cannot contain a nested|cannot be a child|unique "key"/.test(m.text())) pageErrors.push(`${page.url()} :: ${m.text().slice(0, 300)}`); });
}
async function customer(browser: Browser, email: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email); await page.getByLabel("Senha", { exact: true }).fill(E2E_ACCOUNTS[email as keyof typeof E2E_ACCOUNTS]);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.waitForURL(/\/minha-conta/);
  return { ctx, page };
}
async function adminLogin(browser: Browser, email: string = E2E_STAFF.admin.email, password: string = E2E_STAFF.admin.password) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" }); const page = await ctx.newPage(); watch(page);
  await staffLogin(page, { email, password });                  // B1: senha + código do aplicativo (admin de teste com 2FA)
  return { ctx, page };
}
function pngBuffer() {
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t, "latin1"), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(32, 0); ih.writeUInt32BE(32, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ih), chunk("IDAT", deflateSync(Buffer.alloc((32 * 3 + 1) * 32, 90))), chunk("IEND", Buffer.alloc(0))]);
}

test.describe("Etapa 26 — cliente", () => {
  test("Minha Conta → Atendimento → nova conversa (tipo → assunto → pedido → mensagem → anexo) → detalhe; clique duplo = UM", async ({ browser }) => {
    const { ctx, page } = await customer(browser, FABIO);
    await page.getByRole("navigation", { name: "Minha conta" }).getByRole("link", { name: /Atendimento/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Atendimento" })).toBeVisible();
    await shots(page, "cliente-lista");
    await expect(page.getByText("Este é um canal de conversa com a equipe Infinity.")).toBeVisible();          // 26A.2: fica claro que é CONVERSA
    await page.getByRole("link", { name: "Nova conversa" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Nova conversa" })).toBeVisible();
    await page.getByRole("radio", { name: /Problema/ }).check();
    await page.getByRole("radio", { name: "Entrega" }).check();
    const select = page.getByLabel(/Pedido relacionado/);
    const pedido = await select.locator("option").nth(1).getAttribute("value");                   // pedido mais recente do próprio cliente
    await select.selectOption(pedido!);
    const texto = `Mensagem E2E ${Date.now()}: a entrega pode ser feita na portaria?`;
    await page.getByLabel("Sua mensagem").fill(texto);
    await page.locator('input[type="file"]').setInputFiles({ name: "foto-e2e-com-um-nome-de-arquivo-muito-comprido-para-quebrar-linha.png", mimeType: "image/png", buffer: pngBuffer() });
    await expect(page.getByRole("list", { name: "Arquivos escolhidos" })).toContainText("foto-e2e");
    await shots(page, "cliente-novo");
    await page.getByRole("button", { name: "Enviar mensagem" }).dblclick();
    await page.waitForURL(/\/minha-conta\/suporte\/\d+\?enviado=1/);
    await expect(page.getByRole("status").filter({ hasText: "Conversa iniciada" })).toBeVisible();
    const thread = page.getByRole("list", { name: "Mensagens do atendimento" });
    await expect(thread.getByText(texto)).toHaveCount(1);                                         // clique duplo = uma mensagem
    await expect(thread.getByRole("list", { name: "Anexos" })).toContainText("foto-e2e");
    await expect(page.getByRole("link", { name: `Ver pedido #${pedido}` })).toBeVisible();
    await page.goto("/minha-conta/suporte");
    await expect(page.getByRole("link", { name: new RegExp(`Entrega · Pedido #${pedido}`) })).not.toHaveCount(0);
    await ctx.close();
  });

  test("equipe respondeu → indicador → abre (lê) → responde; resolvido: 'ainda preciso de ajuda' reabre", async ({ browser }) => {
    const R = run("scripts/e2e/prepare-stage26.ts", "--replied");                                  // resposta NOVA desta rodada (não lida)
    const R2 = run("scripts/e2e/prepare-stage26.ts", "--replied");                                 // 2ª conversa não lida (várias ao mesmo tempo)
    const { ctx, page } = await customer(browser, FABIO);
    const card = (n: string) => page.locator(`a[href="/minha-conta/suporte/${n}"]`);
    // 26A: o ponto é o indicador GLOBAL — aparece na navegação fora da lista de atendimento
    await page.goto("/minha-conta");
    await expect(page.getByTestId("suporte-nova-resposta")).toBeVisible();
    // entrar na lista apaga o global; cada conversa continua "Nova resposta" até ser aberta
    await page.goto("/minha-conta/suporte");
    await expect(card(R.number).getByText("Nova resposta")).toBeVisible();
    await expect(card(R2.number).getByText("Nova resposta")).toBeVisible();
    await expect(page.getByTestId("suporte-nova-resposta")).toHaveCount(0);
    await page.goto("/minha-conta");
    await expect(page.getByTestId("suporte-nova-resposta")).toHaveCount(0);                          // "visto" persistido no servidor
    await page.goto(`/minha-conta/suporte/${R.number}`);
    await expect(page.getByRole("list", { name: "Mensagens do atendimento" }).getByText("Equipe Infinity")).toBeVisible();
    await expect(page.getByText(/Administrador/)).toHaveCount(0);                                 // sem nome de funcionário (o autor real é o "Administrador" do seed)
    await shots(page, "cliente-detalhe-respondido");
    await page.goto("/minha-conta/suporte");
    await expect(card(R.number).getByText("Nova resposta")).toHaveCount(0);                          // abrir marca SÓ esta conversa como lida
    await expect(card(R2.number).getByText("Nova resposta")).toBeVisible();
    // responder (sem perder o texto em falha é coberto na integração); sucesso limpa e anuncia
    await page.goto(`/minha-conta/suporte/${R.number}`);
    await page.getByLabel("Sua mensagem").fill("Perfeito, obrigado! (E2E)");
    await page.getByRole("button", { name: "Enviar mensagem" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Mensagem enviada" })).toBeVisible();
    await expect(page.getByText("Aguardando resposta da Infinity").first()).toBeVisible();
    // resolvido
    await page.goto(`/minha-conta/suporte/${S.E}`);
    await expect(page.getByRole("heading", { name: "Ainda precisa de ajuda?" })).toBeVisible();
    await expect(page.getByText("Este atendimento foi marcado como resolvido.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar e reabrir a conversa" })).toBeVisible();
    await shots(page, "cliente-detalhe-resolvido");
    await ctx.close();
  });

  test("anexos e caracteres especiais: XSS aparece como TEXTO e não executa; nome de arquivo longo quebra", async ({ browser }) => {
    const { ctx, page } = await customer(browser, FABIO);
    await page.goto(`/minha-conta/suporte/${S.J}`);
    const msg = page.getByTestId("mensagem-texto").first();
    await expect(msg).toContainText("<script>alert('xss')</script>");
    await expect(msg).toContainText("<img src=x onerror=alert(1)>");
    expect(await msg.locator("script, img").count()).toBe(0);
    await page.goto(`/minha-conta/suporte/${S.F}`);
    const anexos = page.getByRole("list", { name: "Anexos" });
    await expect(anexos).toContainText("comprovante-teste.pdf"); await expect(anexos).toContainText("foto-do-defeito");
    const pdfHref = await anexos.getByRole("link", { name: /comprovante-teste\.pdf/ }).getAttribute("href");
    const res = await page.request.get(pdfHref!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toMatch(/^attachment/);                          // PDF nunca inline
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["cache-control"]).toMatch(/no-store/);
    await shots(page, "cliente-detalhe-anexos");
    await ctx.close();
  });

  test("suporte contextual: pedido (continua atendimento existente / abre novo já com o pedido) e devolução", async ({ browser }) => {
    const { ctx, page } = await customer(browser, FABIO);
    await page.goto(`/minha-conta/suporte/${S.A}`);                                              // pedido do atendimento A (em aberto)
    const pedidoA = /#(\d+)/.exec((await page.getByRole("link", { name: /Ver pedido #\d+/ }).textContent())!)![1];
    await page.goto(`/minha-conta/pedidos/${pedidoA}`);
    await expect(page.getByTestId("atendimento-em-andamento")).toBeVisible();
    await page.getByRole("button", { name: "Entrega", exact: true }).click();
    for (const w of [390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await noOverflow(page); }   // regressão: botão novo cabia mal em 320
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("link", { name: "Preciso de ajuda com este pedido" }).click();
    await expect(page.getByRole("radio", { name: "Entrega" })).toBeChecked();
    await expect(page.getByLabel(/Pedido relacionado/)).toHaveValue(pedidoA);
    await page.goto(`/minha-conta/pedidos/${O.E}`);
    await page.getByRole("link", { name: "Tenho uma dúvida sobre minha devolução" }).click();
    await expect(page.getByText("Sobre a devolução deste pedido")).toBeVisible();
    await shots(page, "cliente-novo-devolucao");
    await page.goto(`/minha-conta/suporte/${S.G}`);
    await expect(page.getByRole("link", { name: "Ver devolução" })).toBeVisible();
    await shots(page, "cliente-detalhe-devolucao");
    await ctx.close();
  });
});

test.describe("Etapa 26 — segurança", () => {
  test("IDOR (caso e anexo), CSRF, mass assignment e XSS pela rota; conta errada vê em qual conta está", async ({ browser }) => {
    const { ctx, page } = await customer(browser, FABIO);
    await page.goto(`/minha-conta/suporte/${S.K}`);                                               // atendimento da Elisa
    await expect(page.getByRole("heading", { name: "Não foi possível acessar este atendimento." })).toBeVisible();
    await expect(page.getByTestId("conta-conectada")).toContainText("Fábio");
    await expect(page.getByText("o Fábio NÃO pode abrir")).toHaveCount(0);
    await page.goto(`/minha-conta/suporte/${S.F}`);
    const imgHref = await page.getByRole("list", { name: "Anexos" }).getByRole("link", { name: /foto-do-defeito/ }).getAttribute("href");
    const forged = await page.request.post("/api/suporte", { headers: { origin: "http://site-malicioso.example" }, multipart: { action: "reply", caseNumber: S.A, message: "forjado", clientKey: crypto.randomUUID() }, failOnStatusCode: false });
    expect(forged.status()).toBe(403);
    const extra = await page.request.post("/api/suporte", { headers: { origin: new URL(page.url()).origin }, multipart: { action: "reply", caseNumber: S.A, message: "com campo extra", clientKey: crypto.randomUUID(), status: "resolved" }, failOnStatusCode: false });
    expect(extra.status()).toBe(400);
    const alheio = await page.request.post("/api/suporte", { headers: { origin: new URL(page.url()).origin }, multipart: { action: "reply", caseNumber: S.K, message: "entrando no alheio", clientKey: crypto.randomUUID() }, failOnStatusCode: false });
    expect(alheio.status()).toBe(404);
    await ctx.close();
    const elisa = await customer(browser, ELISA);
    expect((await elisa.page.request.get(imgHref!)).status()).toBe(404);                           // anexo do Fábio
    await elisa.page.goto(`/minha-conta/suporte/${S.A}`);
    await expect(elisa.page.getByRole("heading", { name: "Não foi possível acessar este atendimento." })).toBeVisible();
    await elisa.ctx.close();
  });

  test("papel sem permissão de suporte não entra no atendimento do painel nem baixa anexo", async ({ browser }) => {
    const { ctx, page } = await adminLogin(browser, E2E_STAFF.estoque.email, E2E_STAFF.estoque.password);
    await page.goto("/admin/atendimento");
    await expect(page).toHaveURL(/sem-permissao=1/);
    await expect(page.locator('a[href="/admin/atendimento"]')).toHaveCount(0);   // nem menu, nem aba, nem atalho
    await ctx.close();
  });
});

test.describe("Etapa 26 — painel", () => {
  test("fila → caso → contexto → responde → nota interna → atribui → resolve; nota não aparece para o cliente", async ({ browser }) => {
    const fresh = run("scripts/e2e/prepare-stage26.ts", "--fresh");
    const { ctx, page } = await adminLogin(browser);
    await page.getByRole("navigation", { name: "Seções do painel" }).locator('a[href="/admin/atendimento"]').click();   // entrada "Mensagens"
    await expect(page.getByRole("heading", { level: 1, name: "Conversas" })).toBeVisible();
    await shots(page, "admin-fila");
    // 26A.2: a fila é ordenada pela prioridade (normal + espera curta pode cair na pág. 2) — filtra pelo pedido do caso novo
    await page.goto(`/admin/atendimento?status=waiting_staff&pedido=${fresh.orderNumber}`);
    await page.getByRole("link", { name: new RegExp(`#${fresh.number} ·`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(`#${fresh.number}`) })).toBeVisible();
    await expect(page.getByText(`#${fresh.orderNumber}`).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver pedido" })).toBeVisible();
    await shots(page, "admin-detalhe");
    const NOTE = `NOTA-E2E-${Date.now()} só para a equipe`;
    await page.getByLabel(/Resposta ao cliente/).fill("Olá! Verificamos: o rastreio foi atualizado hoje. (E2E)");
    await page.getByRole("button", { name: "Enviar resposta" }).dblclick();
    await expect(page.getByRole("status").filter({ hasText: /Resposta enviada|já tinha sido enviada/ }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole("list", { name: "Mensagens" }).getByText("o rastreio foi atualizado hoje")).toHaveCount(1);
    await page.getByLabel(/Nova nota interna/).fill(NOTE);
    await page.getByRole("button", { name: "Salvar nota interna" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Nota interna registrada" })).toBeVisible();
    await page.getByRole("button", { name: "Atribuir a mim" }).click();
    await expect(page.getByText("Responsável atualizado.")).toBeVisible();
    await expect(page.getByLabel("Atribuir a")).not.toHaveValue("none");                         // regressão: seletor não pode ficar "Sem responsável"
    await page.getByRole("button", { name: "Marcar como resolvido" }).click();
    await expect(page.getByText(/Situação: “Resolvido”/)).toBeVisible();
    await expect(page.getByRole("list", { name: "Notas internas" })).toContainText(NOTE);
    await shots(page, "admin-detalhe-resolvido");
    await page.goto("/admin/atendimento?status=resolved");
    await expect(page.getByRole("link", { name: new RegExp(`#${fresh.number} ·`) })).toBeVisible();
    await ctx.close();
    // cliente vê a resposta e a situação — nunca a nota
    const c = await customer(browser, FABIO);
    await c.page.goto(`/minha-conta/suporte/${fresh.number}`);
    await expect(c.page.getByText("o rastreio foi atualizado hoje")).toBeVisible();
    await expect(c.page.getByText("Resolvido").first()).toBeVisible();
    expect(await c.page.content()).not.toContain("NOTA-E2E");
    await c.ctx.close();
  });

  test("casos de revisão: com devolução, com anexo, com nota interna; Visão Geral mostra 'aguardando a equipe'", async ({ browser }) => {
    const { ctx, page } = await adminLogin(browser);
    // a fila do atendimento aparece na Visão geral pela faixa "Para fazer agora" (o #41 tirou a linha repetida de baixo)
    const fila = page.getByRole("region", { name: "Para fazer agora" }).getByRole("link", { name: /Conversas aguardando/ });
    await expect(fila).toBeVisible();
    await expect(fila).toHaveAttribute("href", "/admin/atendimento");
    await expect(fila).toContainText(/\b[1-9]\d*\b/);   // com contagem (há casos aguardando a equipe nas fixtures)
    await page.goto(`/admin/atendimento/${S.G}`); await expect(page.getByRole("link", { name: "Ver pós-venda" })).toBeVisible(); await expect(page.getByText("Devolução", { exact: false }).first()).toBeVisible();
    await page.goto(`/admin/atendimento/${S.F}`); await expect(page.getByRole("list", { name: "Anexos" })).toContainText("comprovante-teste.pdf");
    await page.goto(`/admin/atendimento/${S.I}`); await expect(page.getByRole("list", { name: "Notas internas" })).toContainText("NOTA INTERNA (teste)");
    await expect(page.getByText("Mensagens aqui não executam nada")).toBeVisible();
    await ctx.close();
  });
});
