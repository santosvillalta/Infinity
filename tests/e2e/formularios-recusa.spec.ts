import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { recordFormSent } from "./helpers/form-sent";
import { fillStepUp, staffLogin } from "./helpers/staff-login";

/**
 * R-222 (docs/06-riscos-e-bugs/R-222_FORMULARIOS_REACT19.md): depois da resposta de uma server action, o React 19 reinicia o formulário. O que a
 * tela mostra tem de ser o que é enviado — depois de uma RECUSA (a escolha fica) e depois de SALVAR (aparece o valor salvo, não o antigo).
 */
const uid = Date.now().toString(36).toUpperCase();
async function open(page: Page, href: string) { await page.goto(href); await page.waitForLoadState("networkidle"); }

test.describe("R-222 — formulário depois da resposta do servidor", () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test("cupom: R$ 20 pausado, recusado e reenviado, continua R$ 20 pausado; a mensagem diz o que nasceu", async ({ page }) => {
    test.setTimeout(150_000);
    const sent = await recordFormSent(page); await staffLogin(page, E2E_STAFF.admin); await open(page, "/admin/cupons/novo");
    const form = page.locator("#coupon-new"); const save = form.getByRole("button", { name: "Criar cupom" });
    await form.getByLabel("Código do cupom").fill(`R222-${uid}`); await form.getByText("Valor fixo", { exact: true }).click();
    await form.getByLabel("Desconto (R$)").fill("20,00"); await form.getByLabel("Compra mínima (R$)").fill("10,00");     // menor que o desconto: o SERVIDOR recusa
    await form.locator('input[name="isActive"]').uncheck(); await fillStepUp(page);
    await save.click(); await expect.poll(sent.count).toBe(1); await expect(save).toBeEnabled();
    await expect(page).toHaveURL(/\/novo$/);
    await expect.soft(form.locator('input[name="type"][value="fixed"]')).toBeChecked(); await expect.soft(form.locator('input[name="isActive"]')).not.toBeChecked();
    await save.click(); await expect.poll(sent.count).toBe(2); await expect(save).toBeEnabled();                          // reenvio SEM tocar em nada
    const [first, second] = await sent.all();
    expect(first).toMatchObject({ type: ["fixed"], value: ["20,00"] }); expect(first).not.toHaveProperty("isActive");
    expect(second).toEqual(first);

    await form.getByLabel("Compra mínima (R$)").fill("100,00"); await fillStepUp(page); await save.click();
    await page.waitForURL(/\/admin\/cupons\/[0-9a-f-]{36}/);
    await expect(page.getByText(/Cupom criado: R\$\s20,00 de desconto, pausado\./)).toBeVisible();
  });

  test("“Entendi” vale para UMA ação: depois da resposta, o botão trava de novo", async ({ page }) => {
    await staffLogin(page, E2E_STAFF.admin); await open(page, "/admin/promocoes?aba=calendario");
    const box = page.locator("details", { hasText: "Adicionar data ao calendário" }).last(); const go = box.getByRole("button", { name: "Adicionar data" });
    await box.getByLabel("Nome").fill(`Data E2E ${uid}`); await box.getByLabel("Início").fill("2027-05-10"); await box.getByLabel("Fim").fill("2027-05-01");   // fim antes do início: recusado
    await expect(go).toBeDisabled(); await box.getByLabel("Entendi o que vai mudar").check(); await expect(go).toBeEnabled(); await go.click();
    await page.waitForURL(/[?&](err|erro|error|msg)=/); await page.waitForLoadState("networkidle");
    await expect(box.getByLabel("Entendi o que vai mudar")).not.toBeChecked(); await expect(go).toBeDisabled();
  });

  test("produto: lista mostra o valor SALVO, e salvar de novo não desfaz", async ({ page }) => {
    test.setTimeout(120_000);
    const sent = await recordFormSent(page); await staffLogin(page, E2E_STAFF.admin); await open(page, "/admin/produtos");
    await page.locator('a[href^="/admin/produtos/"]').filter({ hasText: /\S/ }).evaluateAll((as) => { const a = as.find((x) => /\/admin\/produtos\/[0-9a-f-]{36}$/.test((x as HTMLAnchorElement).pathname)); (a as HTMLAnchorElement).click(); });
    await page.waitForURL(/\/admin\/produtos\/[0-9a-f-]{36}/); await page.waitForLoadState("networkidle");
    const sale = page.locator('select[name="saleMode"]'); const save = page.getByRole("button", { name: "Salvar informações" });
    const before = await sale.inputValue(); const next = before === "quote" ? "both" : "quote";
    await sale.selectOption(next); await save.click(); await page.waitForURL(/[?&]msg=/); await page.waitForLoadState("networkidle");
    const shown = await sale.inputValue();
    await page.reload(); await page.waitForLoadState("networkidle"); expect(await sale.inputValue()).toBe(next);          // foi mesmo salvo
    await sale.selectOption(before); await save.click(); await expect.poll(sent.count).toBe(1); await page.waitForLoadState("networkidle");
    expect(shown).toBe(next);
  });

  test("produto novo: recusado, o que foi preenchido continua lá", async ({ page }) => {
    await staffLogin(page, E2E_STAFF.admin); await open(page, "/admin/produtos/novo");
    await page.locator('input[name="name"]').fill("Produto R-222"); await page.locator('input[name="sku"]').fill(`R222-${uid}`);
    await page.locator('select[name="saleMode"]').selectOption("quote"); await page.getByText("Frete e estoque", { exact: true }).click();
    await page.locator('input[name="allowBackorder"]').check(); await page.locator('input[name="slug"]').evaluate((e) => { (e as HTMLInputElement).removeAttribute("pattern"); (e as HTMLInputElement).value = "INVÁLIDO !"; });
    await page.getByRole("button", { name: "Criar produto (rascunho)" }).click(); await expect(page.locator("main").getByRole("alert").first()).toBeVisible();
    await expect(page.locator('input[name="name"]')).toHaveValue("Produto R-222"); await expect(page.locator('select[name="saleMode"]')).toHaveValue("quote");
    await expect(page.locator('input[name="allowBackorder"]')).toBeChecked();
  });

  test("liberar códigos: a finalidade escolhida não volta para “Todas”", async ({ page }) => {
    const sent = await recordFormSent(page); page.on("dialog", (d) => void d.accept());
    await staffLogin(page, E2E_STAFF.admin); await open(page, "/admin/atendimento/codigos");
    const purpose = page.locator('select[name="purpose"]'); const value = await purpose.locator("option").nth(1).getAttribute("value");
    await page.locator('input[name="email"]').fill("a@b"); await purpose.selectOption(value!); await page.locator('input[name="confirmed"]').check(); await fillStepUp(page);
    await page.getByRole("button", { name: "Liberar códigos deste e-mail" }).click(); await expect.poll(sent.count).toBe(1); await expect(page.locator("main").getByRole("alert").first()).toBeVisible();
    await expect(purpose).toHaveValue(value!); await expect(page.locator('input[name="email"]')).toHaveValue("a@b"); await expect(page.locator('input[name="stepUpCode"]')).toHaveValue("");
  });

  test("usuário novo: recusado, nome, e-mail e papéis marcados continuam", async ({ page }) => {
    await staffLogin(page, E2E_STAFF.admin); await open(page, "/admin/usuarios");
    const form = page.locator("form", { has: page.getByRole("button", { name: "Criar usuário" }) });
    await form.locator('input[name="name"]').fill("Pessoa R-222"); await form.locator('input[name="email"]').fill("pessoa.r222@exemplo.com");
    const role = form.locator('input[name="roles"]').last(); await role.check(); await form.locator('input[name="stepUpCode"]').fill("000000");   // ação de acesso: confere o código sempre
    await form.getByRole("button", { name: "Criar usuário" }).click(); await expect(form.getByRole("alert").first()).toBeVisible();
    await expect(form.locator('input[name="name"]')).toHaveValue("Pessoa R-222"); await expect(role).toBeChecked(); await expect(form.locator('input[name="stepUpCode"]')).toHaveValue("");
  });
});
