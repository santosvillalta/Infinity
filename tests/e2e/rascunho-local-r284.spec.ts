import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * r284 (revisão do #278): as promessas do texto guardado por 12 h, no NAVEGADOR e em build de produção. Cada caso reproduz o defeito achado pelo revisor
 * (falha no código de antes) e confere o conserto: salvar com sucesso apaga o rascunho em TODAS as telas (M2), o registro que mudou avisa antes de
 * restaurar (M3), o que se digita com a faixa aberta não se perde (B1), texto de e-mail do parceiro é guardado só sem dado de pessoa (B2), só se
 * promete "guardado" quando ficou guardado (B3), Sair em uma aba para as outras (B4) e Restaurar abre a parte fechada (B5).
 */
const CHAVE = "infinity:rascunho:v1:";
const LONGO = "Módulo LED P3.9 para uso externo, com proteção contra chuva, cabo de dados e parafusos de fixação. Texto de teste do rascunho local.";
const unico = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`.toUpperCase();

const guardados = (page: Page) => page.evaluate((p) => Object.entries(localStorage).filter(([k]) => k.startsWith(p) && !/__(saiu|quem)$/.test(k)), CHAVE);
const abrirTudo = (campo: Locator) => campo.evaluate((t) => { for (let d = t.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.setAttribute("open", ""); });

/** Digita e espera o guardar (pausa de 1 s); se a página ainda não "acordou", limpa e digita de novo até guardar. */
async function digitar(page: Page, campo: Locator, texto: string) {
  await expect(async () => {
    await campo.fill("");
    await campo.fill(texto);
    await page.waitForTimeout(1500);
    expect((await guardados(page)).length).toBeGreaterThan(0);
  }).toPass({ timeout: 90_000 });
}
const faixa = (page: Page) => page.getByText(/Recuperamos o que você digitava às \d{2}:\d{2}\./);
const descricao = (page: Page) => page.locator('textarea[name="descriptionHtml"]');

/** Sessão vencida de verdade: sai da página (nada em voo que renove o cookie), apaga os cookies e confirma que a tela de entrada aparece (com sessão ela redireciona para o painel). */
async function sessaoVence(page: Page, context: BrowserContext) {
  await page.goto("about:blank");
  await expect(async () => {
    await context.clearCookies();
    await page.goto("/admin/login", { timeout: 30_000 });
    await expect(page.getByLabel(/e-mail/i)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
}

async function abrirProdutoParaEditar(page: Page) {
  await page.goto("/admin/produtos?q=PIX-P39-OUT");
  await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/ }).first().click();
  await expect(descricao(page)).toBeAttached({ timeout: 90_000 });
  await abrirTudo(descricao(page));
}

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(`r284 — ${nome}`, () => {
    test.use({ viewport });

    test("M2 produto novo: criar com sucesso apaga o rascunho; voltar a 'Novo produto' não oferece a descrição do anterior", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/produtos/novo");
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await page.locator('input[name="name"]').fill(`Produto de teste ${unico()}`);
      await page.locator('input[name="sku"]').fill(`R284-${unico()}`);
      await abrirTudo(descricao(page));
      await digitar(page, descricao(page), LONGO);
      await page.getByRole("button", { name: /^Criar produto/ }).click();
      await expect(page).toHaveURL(/\/admin\/produtos\/[0-9a-f-]{36}/, { timeout: 60_000 });
      await expect.poll(async () => (await guardados(page)).length, { timeout: 15_000 }).toBe(0);
      await page.goto("/admin/produtos/novo");
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 60_000 });
      await expect(faixa(page)).toHaveCount(0);
      await expect(descricao(page)).toHaveValue("");
    });

    test("M2 produto: editar e salvar com sucesso apaga o rascunho; recarregar não mostra a faixa", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      const texto = `${LONGO} Versão ${unico()}. `;   // com espaço no fim (r286 O1): foi o que o código antigo deixava passar
      await digitar(page, descricao(page), texto);
      await page.getByRole("button", { name: /^Salvar/ }).first().click();
      await expect.poll(async () => (await guardados(page)).length, { timeout: 30_000 }).toBe(0);
      await page.reload();
      await expect(descricao(page)).toBeAttached({ timeout: 90_000 });
      await expect(descricao(page)).toHaveValue(texto.trim());
      await expect(faixa(page)).toHaveCount(0);
    });

    test("M2 políticas: salvar e publicar com sucesso apaga o rascunho", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/politicas");
      const texto = page.locator("#texto-politica");
      await expect(texto).toBeVisible({ timeout: 90_000 });
      const novo = `${LONGO} Política de teste ${unico()}. \n`;   // com espaço e linha no fim (r286 O1)
      await digitar(page, texto, novo);
      await fillStepUp(page);
      await page.getByRole("button", { name: "Salvar e publicar" }).click();
      await expect.poll(async () => (await guardados(page)).length, { timeout: 30_000 }).toBe(0);
      await page.reload();
      await expect(page.locator("#texto-politica")).toBeVisible({ timeout: 90_000 });
      await expect(faixa(page)).toHaveCount(0);
    });

    test("M2 parceiro novo: criar com sucesso apaga o rascunho", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/parceiros/novo");
      const id = unico().toLowerCase();
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await page.locator('input[name="name"]').fill(`Parceiro ${id}`);
      await page.locator('input[name="slug"]').fill(`p${id}`.slice(0, 30));
      await page.locator('input[name="percent"]').fill("5");
      const topo = page.locator('textarea[name="text_topo"]');
      await abrirTudo(topo);
      await digitar(page, topo, "Compre com o parceiro e ganhe atendimento prioritário na sua primeira compra.");
      await page.getByRole("button", { name: "Criar parceiro" }).click();
      await expect(page).toHaveURL(/\/admin\/parceiros\/[0-9a-f-]{36}/, { timeout: 60_000 });
      await expect.poll(async () => (await guardados(page)).length, { timeout: 15_000 }).toBe(0);
    });

    test("M3 produto: outra pessoa salvou depois → a faixa avisa ANTES de restaurar e não passa por cima em silêncio", async ({ page, browser, baseURL }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      await digitar(page, descricao(page), `${LONGO} (rascunho antigo)`);
      // o texto do servidor muda depois: outra pessoa corrige e salva (outra aba)
      const ctx = await browser.newContext({ baseURL, viewport });          // outra pessoa, outro navegador (outro armazenamento)
      const outra = await ctx.newPage();
      await staffLogin(outra, E2E_STAFF.admin, { fresh: true });
      await outra.goto(page.url());
      await expect(descricao(outra)).toBeAttached({ timeout: 90_000 });
      const corrigido = `Correção feita depois ${unico()}.`;
      await abrirTudo(descricao(outra));
      await outra.locator('textarea[name="descriptionHtml"]').fill(corrigido);
      await outra.getByRole("button", { name: /^Salvar/ }).first().click();
      await expect(outra.getByText(/salv/i).first()).toBeVisible({ timeout: 30_000 });
      await ctx.close();
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("[data-draft-stale]")).toContainText("foi alterado depois que você começou a escrever");
      await expect(page.getByRole("button", { name: "Restaurar mesmo assim" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Restaurar meu texto" })).toHaveCount(0);
      await expect(descricao(page)).toHaveValue(corrigido);                                        // nada foi trocado sozinho
      await page.getByRole("button", { name: "Restaurar mesmo assim" }).click();
      await expect(descricao(page)).toHaveValue(/rascunho antigo/);                                // só depois da escolha
    });

    test("M1 sessão vencida NÃO apaga o texto: ao entrar de novo ele é oferecido; outra pessoa entrando não vê nada e o apaga", async ({ page, context }) => {
      test.setTimeout(120_000);
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      const texto = `${LONGO} (sessão vai vencer ${unico()})`;
      await digitar(page, descricao(page), texto);
      const urlDoProduto = page.url();
      await sessaoVence(page, context);                                                            // a sessão venceu
      expect((await guardados(page)).length).toBe(1);                                              // a tela de entrada não apagou nada
      await staffLogin(page, E2E_STAFF.admin, { fresh: true });                                    // a mesma pessoa entra de novo
      expect((await guardados(page)).length).toBe(1);
      await page.goto(urlDoProduto);
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await page.getByRole("button", { name: /^Restaurar/ }).click();
      await expect(descricao(page)).toHaveValue(texto);
      await sessaoVence(page, context);                                                            // de novo; agora entra OUTRA pessoa
      await staffLogin(page, E2E_STAFF.estoque, { fresh: true });
      await expect.poll(async () => (await guardados(page)).length, { timeout: 15_000 }).toBe(0);  // o texto da outra pessoa saiu
      await page.goto(urlDoProduto);
      await expect(faixa(page)).toHaveCount(0);
    });

    test("M3 sem mudança no registro: a faixa é a de sempre (sem o aviso)", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      await digitar(page, descricao(page), `${LONGO} (sem mudança) ${unico()}`);
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("[data-draft-stale]")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Restaurar meu texto" })).toBeVisible();
    });

    test("M2 guia: salvar rascunho com sucesso apaga o rascunho local", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/guias");
      await page.getByRole("button", { name: "Novo guia", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/guias\/(?!textos)[^/]+$/, { timeout: 60_000 });
      await expect(page.getByLabel("Título da página")).toBeVisible({ timeout: 90_000 });
      await digitar(page, page.getByLabel("Título da página"), `Guia r284 ${unico()}`);
      await page.getByRole("button", { name: "Salvar rascunho" }).last().click();
      await expect(page.getByText("Rascunho salvo. A loja não mudou.")).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => (await guardados(page)).length, { timeout: 15_000 }).toBe(0);
    });

    test("M3 guia: outra pessoa salvou uma versão nova depois → a faixa avisa antes de restaurar", async ({ page, browser, baseURL }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/guias");
      await page.getByRole("button", { name: "Novo guia", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/guias\/(?!textos)[^/]+$/, { timeout: 60_000 });
      await expect(page.getByLabel("Título da página")).toBeVisible({ timeout: 90_000 });
      const meu = `Meu título antigo ${unico()}`;
      await digitar(page, page.getByLabel("Título da página"), meu);
      const ctx = await browser.newContext({ baseURL, viewport });          // outra pessoa, outro navegador (outro armazenamento)
      const outra = await ctx.newPage();
      await staffLogin(outra, E2E_STAFF.admin, { fresh: true });
      await outra.goto(page.url());
      await expect(outra.getByLabel("Título da página")).toBeVisible({ timeout: 90_000 });
      await outra.getByLabel("Título da página").fill(`Título novo de outra pessoa ${unico()}`);
      await outra.getByRole("button", { name: "Salvar rascunho" }).last().click();
      await expect(outra.getByText("Rascunho salvo. A loja não mudou.")).toBeVisible({ timeout: 30_000 });
      await ctx.close();
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("[data-draft-stale]")).toContainText("foi alterado depois que você começou a escrever");
      await expect(page.getByRole("button", { name: "Restaurar mesmo assim" })).toBeVisible();
      await expect(page.getByLabel("Título da página")).not.toHaveValue(meu);                              // nada trocado sozinho
    });

    test("B1 faixa aberta: o que se digita de novo não se perde e o texto antigo continua à escolha", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      const antigo = `${LONGO} (antigo ${unico()})`;
      await digitar(page, descricao(page), antigo);
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await abrirTudo(descricao(page));
      const novo = `Texto novo digitado com a faixa aberta ${unico()}`;
      await descricao(page).fill(novo);
      await page.waitForTimeout(1800);
      const [, bruto] = (await guardados(page))[0];
      expect(JSON.parse(bruto).fields.descriptionHtml).toBe(novo);                                 // o novo está guardado (no topo)
      expect(JSON.parse(bruto).older[0].fields.descriptionHtml).toBe(antigo);                      // o antigo não foi apagado
      await page.getByRole("button", { name: "Descartar" }).click();                               // descartar o antigo: o novo continua guardado
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await page.getByRole("button", { name: /^Restaurar/ }).click();
      await abrirTudo(descricao(page));
      await expect(descricao(page)).toHaveValue(novo);
    });

    test("B2 texto de e-mail do parceiro: é guardado; com dado de pessoa não é guardado e a tela avisa", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/parceiros/novo");
      const email = page.locator('textarea[name="text_email"]');
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await abrirTudo(email);
      await digitar(page, email, "Obrigado por comprar pelo nosso parceiro. Qualquer dúvida, responda este e-mail.");
      expect(JSON.stringify(await guardados(page))).toContain("text_email");
      await email.fill("Fale com ana.souza@exemplo.com ou (11) 91234-5678");
      await page.waitForTimeout(1800);
      const aviso = email.locator("xpath=following-sibling::p[@data-draft-skipped]");                // o aviso pequeno fica colado ao campo...
      await expect(aviso).toBeVisible();
      await expect(aviso).toContainText("Este texto não fica guardado neste aparelho");
      const idAviso = await aviso.getAttribute("id");
      expect(await email.getAttribute("aria-describedby")).toContain(idAviso!);                       // ...e o leitor de tela o lê junto com o campo
      await expect(page.locator("[data-draft-notices] [data-draft-skipped]")).toHaveCount(0);        // nada no topo
      await email.fill("Obrigado por comprar pelo nosso parceiro.");
      await page.waitForTimeout(1800);
      await expect(page.locator("[data-draft-skipped]")).toHaveCount(0);                              // trocou o texto: o aviso some e o campo volta ao normal
      expect(await email.getAttribute("aria-describedby")).toBeNull();
      await email.fill("Fale com ana.souza@exemplo.com ou (11) 91234-5678");
      await page.waitForTimeout(1800);
      expect(JSON.stringify(await guardados(page))).not.toContain("ana.souza");
      expect(JSON.stringify(await guardados(page))).not.toContain("91234");
    });

    test("B3 envio sem resposta: aviso AMARELO ('Atenção:'), nunca falha vermelha, no cadastro de produto e no de parceiro", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/produtos/novo");
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await page.locator('input[name="name"]').fill(`Produto sem resposta ${unico()}`);
      await page.locator('input[name="sku"]').fill(`R284-${unico()}`);
      await abrirTudo(descricao(page));
      await digitar(page, descricao(page), LONGO);
      await page.route("**/admin/produtos/novo**", (r) => (r.request().method() === "POST" ? r.abort("connectionreset") : r.continue()));
      await page.getByRole("button", { name: /^Criar produto/ }).click();
      const aviso = page.getByRole("status").filter({ hasText: /Não recebemos a confirmação/ });
      await expect(aviso).toBeVisible({ timeout: 60_000 });
      await expect(aviso).toContainText("Atenção:");
      await expect(aviso).not.toContainText("Não foi possível");
      await expect(page.getByRole("alert").filter({ hasText: /Não recebemos a confirmação/ })).toHaveCount(0);
      await page.unroute("**/admin/produtos/novo**");
      await page.goto("/admin/parceiros/novo");
      const id = unico().toLowerCase();
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await page.locator('input[name="name"]').fill(`Parceiro ${id}`);
      await page.locator('input[name="slug"]').fill(`p${id}`.slice(0, 30));
      await page.locator('input[name="percent"]').fill("5");
      const topo = page.locator('textarea[name="text_topo"]');
      await abrirTudo(topo);
      await digitar(page, topo, "Compre com o parceiro e ganhe atendimento prioritário na sua primeira compra.");
      await page.route("**/admin/parceiros/novo**", (r) => (r.request().method() === "POST" ? r.abort("connectionreset") : r.continue()));
      await page.getByRole("button", { name: "Criar parceiro" }).click();
      const avisoP = page.getByRole("status").filter({ hasText: /Não recebemos a confirmação\. Veja em outra aba se o parceiro/ });
      await expect(avisoP).toBeVisible({ timeout: 60_000 });
      await expect(avisoP).toContainText("Atenção:");
      await expect(avisoP).not.toContainText("Não foi possível");
      await expect(topo).toHaveValue(/Compre com o parceiro/);
    });

    test("B3 sem internet: só campo curto digitado → não promete 'guardado'; com texto longo → promete", async ({ page, context }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/produtos/novo");
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await context.setOffline(true);
      await expect(page.getByText("Sem internet.")).toBeVisible({ timeout: 30_000 });
      await page.locator('input[name="name"]').fill("Só o nome, campo curto");
      await page.waitForTimeout(1800);
      expect((await guardados(page)).length).toBe(0);
      await expect(page.getByText(/Os textos longos que você digitou estão guardados/)).toHaveCount(0);
      await abrirTudo(descricao(page));
      await descricao(page).fill(LONGO);
      await expect(page.getByText(/Os textos longos que você digitou estão guardados neste aparelho\./)).toBeVisible({ timeout: 15_000 });
      await context.setOffline(false);
    });

    test("B4 Sair em uma aba: a outra aba aberta não grava de novo", async ({ page, context }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      await digitar(page, descricao(page), `${LONGO} (antes de sair)`);
      const outra = await context.newPage();
      await outra.goto("/admin");
      if (!(await outra.getByRole("button", { name: "Sair" }).first().isVisible())) await outra.getByRole("button", { name: /menu/i }).first().click();   // no celular o Sair fica no menu
      await outra.locator("form[data-sign-out] button").filter({ visible: true }).first().click();
      await expect(outra).toHaveURL(/login/, { timeout: 60_000 });
      await page.waitForTimeout(500);
      await descricao(page).fill(`${LONGO} (digitado depois de sair em outra aba)`);
      await page.waitForTimeout(2000);
      expect((await guardados(page)).length).toBe(0);
    });

    test("B5 produto novo: Restaurar abre a parte fechada que recebeu o texto", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/produtos/novo");
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await abrirTudo(descricao(page));
      await digitar(page, descricao(page), `${LONGO} ${unico()}`);
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await expect(descricao(page)).toBeHidden();                                                  // a parte está fechada
      await page.getByRole("button", { name: /^Restaurar/ }).click();
      await expect(descricao(page)).toBeVisible();                                                 // abriu
      await expect(descricao(page)).toHaveValue(/Módulo LED P3.9/);
    });
  });
}
