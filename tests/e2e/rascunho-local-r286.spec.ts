import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_STAFF, E2E_TOTP } from "../../scripts/e2e/accounts";
import { freshTotp, staffLogin } from "./helpers/staff-login";

/**
 * r286 (reconferência do #278): UMA regra — o texto guardado só some por salvar com sucesso AQUELE texto, Descartar AQUELE texto, Sair, 12 h ou outra pessoa
 * entrar. Cada caso é um caso do revisor (M1, M2, M3, B1, B2, B3, B4), no navegador e em build de produção, em computador e celular.
 */
const CHAVE = "infinity:rascunho:v1:";
const LONGO = "Módulo LED P3.9 para uso externo, com proteção contra chuva, cabo de dados e parafusos de fixação. Texto de teste do rascunho local.";
const unico = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`.toUpperCase();

/** Só os textos (a marca de dono `__quem` não conta). */
const guardados = (page: Page) => page.evaluate((p) => Object.entries(localStorage).filter(([k]) => k.startsWith(p) && !/__(saiu|quem)$/.test(k)), CHAVE);
const abrirTudo = (campo: Locator) => campo.evaluate((t) => { for (let d = t.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.setAttribute("open", ""); });
const faixa = (page: Page) => page.getByText(/Recuperamos o que você digitava às \d{2}:\d{2}\./);
const descricao = (page: Page) => page.locator('textarea[name="descriptionHtml"]');

/** Digita e espera o guardar (pausa de 1 s); se a página ainda não "acordou", limpa e digita de novo até guardar. */
async function digitar(page: Page, campo: Locator, texto: string, minimo = 1) {
  await expect(async () => {
    await campo.fill("");
    await campo.fill(texto);
    await page.waitForTimeout(1500);
    expect((await guardados(page)).length).toBeGreaterThanOrEqual(minimo);
  }).toPass({ timeout: 90_000 });
}
async function abrirProdutoParaEditar(page: Page) {
  await page.goto("/admin/produtos?q=PIX-P39-OUT");
  await page.getByRole("link", { name: /Pixel\/lâmpada LED P3.9 outdoor/ }).first().click();
  await expect(descricao(page)).toBeAttached({ timeout: 90_000 });
  await abrirTudo(descricao(page));
}
const restaurar = (page: Page) => page.getByRole("button", { name: /^Restaurar/ }).click();
const textoGuardado = async (page: Page, campo: string) => (await guardados(page)).map(([, v]) => JSON.parse(v) as { fields: Record<string, string>; older?: { fields: Record<string, string> }[] }).map((e) => [e.fields[campo], ...(e.older ?? []).map((o) => o.fields[campo])]);

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(`r286 — ${nome}`, () => {
    test.use({ viewport });

    test("M1 o envio que falhou NÃO é apagado quando OUTRA tela dá certo (produto falha, parceiro é criado, o texto do produto volta)", async ({ page }) => {
      test.setTimeout(150_000);
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      const texto = `${LONGO} (envio vai falhar ${unico()})`;
      await digitar(page, descricao(page), texto);
      const urlDoProduto = page.url();
      await page.route("**/admin/**", (r) => (r.request().method() === "POST" ? r.abort("connectionreset") : r.continue()));
      await page.getByRole("button", { name: /^Salvar/ }).first().click();
      await expect(page.getByTestId("erro-painel")).toBeVisible({ timeout: 60_000 });                     // a tela de erro, com a promessa de 12 horas
      await page.unroute("**/admin/**");
      expect(await textoGuardado(page, "descriptionHtml")).toEqual([[texto]]);
      await page.goto("/admin/parceiros/novo");                                                            // outra tela, que dá certo
      const id = unico().toLowerCase();
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await page.locator('input[name="name"]').fill(`Parceiro ${id}`);
      await page.locator('input[name="slug"]').fill(`p${id}`.slice(0, 30));
      await page.locator('input[name="percent"]').fill("5");
      await page.getByRole("button", { name: "Criar parceiro" }).click();
      await expect(page).toHaveURL(/\/admin\/parceiros\/[0-9a-f-]{36}/, { timeout: 60_000 });
      await page.waitForTimeout(2500);
      expect(await textoGuardado(page, "descriptionHtml")).toEqual([[texto]]);                             // o texto do produto continua no aparelho
      await page.goto(urlDoProduto);
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });                                         // e é oferecido de volta
    });

    test("M2 faixa aberta + um toque no campo: Restaurar põe o texto antigo e o que estava digitado vira a oferta (nada se perde)", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/politicas");
      const campo = page.locator("#texto-politica");
      await expect(campo).toBeVisible({ timeout: 90_000 });
      const antigo = `${LONGO} (política antiga ${unico()}) `;                                            // com espaço no fim
      await digitar(page, campo, antigo);
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      const doServidor = await campo.inputValue();
      await campo.press("Control+End"); await campo.pressSequentially("x");                                        // o toque sem querer
      await page.waitForTimeout(1800);
      await restaurar(page);
      await expect(campo).toHaveValue(antigo);                                                             // o antigo veio
      await expect(faixa(page)).toBeVisible();                                                             // e o que estava digitado é a oferta
      await restaurar(page);
      await expect(campo).toHaveValue(`${doServidor}x`);                                                   // trocar de novo desfaz
      await campo.press("Control+End"); await campo.pressSequentially("y");                                       // digitar mais uma letra não apaga o outro texto
      await page.waitForTimeout(1800);
      const todos = (await textoGuardado(page, "text")).flat();
      expect(todos).toContain(antigo); expect(todos).toContain(`${doServidor}xy`);
    });

    test("B1 dois textos guardados: a faixa oferece o mais novo e, depois da escolha, o outro", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirProdutoParaEditar(page);
      const antigo = `${LONGO} (antigo ${unico()})`, novo = `${LONGO} (novo ${unico()})`;
      await digitar(page, descricao(page), antigo);
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await abrirTudo(descricao(page));
      await descricao(page).fill(novo);                                                                    // digitou por cima, sem olhar a faixa
      await page.waitForTimeout(1800);
      expect(await textoGuardado(page, "descriptionHtml")).toEqual([[novo, antigo]]);                      // os dois, o novo no topo
      await page.reload();                                                                                 // a tela cai e volta
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await restaurar(page);
      await abrirTudo(descricao(page));
      await expect(descricao(page)).toHaveValue(novo);                                                     // ofereceu o mais novo
      await expect(faixa(page)).toBeVisible();                                                             // e agora oferece o outro
      await restaurar(page);
      await expect(descricao(page)).toHaveValue(antigo);
      await page.getByRole("button", { name: "Descartar" }).click();                                       // descarta só o oferecido
      await expect(faixa(page)).toHaveCount(0);
      expect(await textoGuardado(page, "descriptionHtml")).toEqual([[antigo]]);
    });

    test("B2 guia: salvar com a faixa aberta não apaga o texto oferecido (e a faixa avisa que o guia mudou)", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/guias");
      await page.getByRole("button", { name: "Novo guia", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/guias\/(?!textos)[^/]+$/, { timeout: 60_000 });
      const titulo = page.getByLabel("Título da página");
      await expect(titulo).toBeVisible({ timeout: 90_000 });
      const meu = `Meu título guardado ${unico()}`;
      await digitar(page, titulo, meu);
      await page.reload();
      await expect(faixa(page)).toBeVisible({ timeout: 60_000 });
      await page.getByRole("button", { name: "Salvar rascunho" }).last().click();                          // salva o guia como está no servidor
      await expect(page.getByText("Rascunho salvo. A loja não mudou.")).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      await expect(faixa(page)).toBeVisible();                                                             // a oferta continua
      await expect(page.locator("[data-draft-stale]")).toBeVisible();                                      // e avisa que o guia mudou depois
      expect((await guardados(page)).length).toBe(1);
      await page.getByRole("button", { name: "Restaurar mesmo assim" }).click();
      await expect(titulo).toHaveValue(meu);
    });

    test("M3 Sair e entrar de novo NA MESMA aba (sem recarregar): volta a guardar", async ({ page }) => {
      test.setTimeout(180_000);
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin");
      await expect(page.locator("form[data-sign-out]").first()).toBeAttached({ timeout: 60_000 });
      await page.waitForTimeout(2500);
      await page.evaluate(() => { (window as unknown as { __aba: number }).__aba = 1; });
      if (!(await page.getByRole("button", { name: "Sair" }).first().isVisible())) await page.getByRole("button", { name: /menu/i }).first().click();
      await page.locator("form[data-sign-out] button").filter({ visible: true }).first().click();
      await page.waitForURL(/\/admin\/login/, { timeout: 60_000 });
      await page.getByLabel(/e-mail/i).fill(E2E_STAFF.admin.email);
      await page.getByLabel(/senha/i).fill(E2E_STAFF.admin.password);
      await page.getByRole("button", { name: /entrar/i }).click();
      await page.waitForURL(/login\/codigo/, { timeout: 60_000 });
      await page.getByLabel(/código de 6 dígitos/i).fill(await freshTotp(E2E_TOTP[E2E_STAFF.admin.email]!));
      await page.getByRole("button", { name: /confirmar e entrar/i }).click();
      await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 60_000 });
      await page.waitForTimeout(2500);
      expect(await page.evaluate(() => (window as unknown as { __aba?: number }).__aba ?? 0)).toBe(1);     // a mesma página viva: nada recarregou
      const ir = (href: string) => page.evaluate((h) => (document.querySelector(`a[href="${h}"]`) as HTMLElement | null)?.click(), href);   // pelo menu e pelos links, SEM recarregar
      await ir("/admin/produtos");
      await page.waitForURL(/\/admin\/produtos(\?.*)?$/, { timeout: 60_000 });
      await expect(page.locator('a[href="/admin/produtos/novo"]').first()).toBeAttached({ timeout: 60_000 });
      await ir("/admin/produtos/novo");
      await expect(descricao(page)).toBeAttached({ timeout: 60_000 });
      await abrirTudo(descricao(page));
      expect(await page.evaluate(() => (window as unknown as { __aba?: number }).__aba ?? 0)).toBe(1);   // continua a mesma página viva
      await digitar(page, descricao(page), `${LONGO} (depois de voltar ${unico()})`);                  // volta a guardar
    });

    test("B3 aba velha, OUTRA pessoa entrou por outra aba: a aba velha não guarda mais nada (nunca com o nome da outra)", async ({ page, context }) => {
      test.setTimeout(180_000);
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/produtos/novo");
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await abrirTudo(descricao(page));
      await digitar(page, descricao(page), `${LONGO} (texto da pessoa A ${unico()})`);
      const idDeA = (await guardados(page))[0][0].slice(CHAVE.length).split(":")[0];
      await context.clearCookies();                                                                        // a sessão de A venceu
      const b = await context.newPage();
      await staffLogin(b, E2E_STAFF.estoque, { fresh: true });                                             // B entra por outra aba
      await b.waitForTimeout(2500);
      expect((await guardados(b)).length).toBe(0);                                                         // o texto de A saiu na entrada de B
      await descricao(page).fill(`${LONGO} (digitado na aba velha, com B já dentro ${unico()})`);
      await page.waitForTimeout(2000);
      expect((await guardados(page)).length).toBe(0);                                                      // a aba velha não gravou nada
      await b.goto("/admin/produtos/novo");
      await expect(b.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      await abrirTudo(descricao(b));
      await digitar(b, descricao(b), `${LONGO} (texto da pessoa B ${unico()})`);                           // B guarda normalmente
      const chaves = (await guardados(b)).map(([k]) => k.slice(CHAVE.length).split(":")[0]);
      expect(chaves).toHaveLength(1); expect(chaves[0]).not.toBe(idDeA);
      await b.close();
      await context.clearCookies();
    });

    test("B4 telefone e CNPJ em mais formatos: texto da loja com eles não é guardado e a tela avisa; medidas e códigos da loja passam", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/parceiros/novo");
      await expect(page.locator('input[name="name"]')).toBeVisible({ timeout: 90_000 });
      const email = page.locator('textarea[name="text_email"]');
      await abrirTudo(email);
      await expect(async () => { await email.fill("x"); await page.waitForTimeout(1300); expect((await guardados(page)).length).toBe(1); }).toPass({ timeout: 90_000 });   // a página já guarda
      const comDados = ["Ligue 11 91234-5678 ", "Ligue 11 91234 5678", "Ligue (11) 91234 5678", "Fixo 1134567890", "Fixo (11) 3456 7890", "CNPJ 12345678000195", "Escreva para ana@exemplo.com"];
      for (const t of comDados) {
        await email.fill(t); await page.waitForTimeout(1400);
        await expect(email.locator("xpath=following-sibling::p[@data-draft-skipped]"), `"${t}" deveria avisar`).toBeVisible();
        expect(JSON.stringify(await guardados(page)), `"${t}" não pode ir ao navegador`).not.toMatch(/91234|3456|12345678000195|ana@/);
      }
      const daLoja = ["Módulo 320 x 160 mm, P3.9, 220 V. Fita 12 V 5050 60 LEDs/m", "Código de barras 7891234567895, cupom de 12/12/2026 a 31/12/2026, preço R$ 1.299,90"];
      for (const t of daLoja) {
        await email.fill(t); await page.waitForTimeout(1400);
        await expect(page.locator("[data-draft-skipped]"), `"${t}" não deveria avisar`).toHaveCount(0);
        expect(JSON.stringify(await guardados(page))).toContain(t.slice(0, 20));
      }
    });
  });
}
