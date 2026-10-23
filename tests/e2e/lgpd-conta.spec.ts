/**
 * LGPD, PR-L3 — "Seus dados e privacidade" em Minha conta (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15), pelo navegador:
 * baixar os dados, trocar o e-mail com os dois códigos, "não fui eu" pelo link do e-mail antigo, pedir a exclusão e cancelar pelo link do
 * e-mail sem entrar. Cada formulário é mirado pelo SEU id e os campos pelo atributo `name` (V-29, V-47: a página tem vários campos de
 * código). Celular e computador.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";

const OUTBOX = path.resolve("storage/dev-outbox");
type Mail = { to: string; subject: string; text: string; at: string };
async function mailFor(email: string, after: number, subject: string): Promise<Mail> {
  for (let i = 0; i < 60; i++) {
    const files = (() => { try { return readdirSync(OUTBOX).filter((f) => f.endsWith(".json")).sort().reverse(); } catch { return []; } })();
    for (const f of files) {
      const m = JSON.parse(readFileSync(path.join(OUTBOX, f), "utf8")) as Mail;
      if (m.to === email && m.subject === subject && Date.parse(m.at) >= after) return m;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`nenhum e-mail "${subject}" para ${email}`);
}
const codeOf = (m: Mail) => /\b(\d{6})\b/.exec(m.text)![1]!;
const linkOf = (m: Mail, p: string) => new RegExp(`(${p.replace(/[/?]/g, "\\$&")}\\?t=[A-Za-z0-9_-]+)`).exec(m.text)![1]!;
const SENHA = "frase de teste da privacidade";

/** Conta nova pelo cadastro de verdade (código do e-mail), já dentro de Minha conta. */
async function newAccount(browser: Browser, email: string, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" }); const page = await ctx.newPage();
  await page.goto("/criar-conta");
  await page.getByLabel("Nome", { exact: true }).fill("Titular Privacidade"); await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(SENHA); await page.getByLabel("Confirmar senha", { exact: true }).fill(SENHA);
  const t0 = Date.now() - 1000;
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.waitForURL(/\/confirmar-email/);
  await page.getByLabel("Código de 6 dígitos").fill(codeOf(await mailFor(email, t0, "Confirme seu e-mail na Infinity")));
  await page.getByRole("button", { name: "Confirmar e entrar" }).click();
  await page.waitForURL(/\/minha-conta$/);
  return { ctx, page };
}
const privacy = async (page: Page) => { await page.goto("/minha-conta/privacidade"); await page.waitForLoadState("networkidle"); };

test.describe("LGPD — Seus dados e privacidade", () => {
  test("baixar os dados: código no e-mail, o arquivo é o da conta (sem anotações internas) e sai o aviso por e-mail", async ({ browser }) => {
    const email = `baixar.${Date.now()}@exemplo.com`;
    const { ctx, page } = await newAccount(browser, email);
    await privacy(page);
    await expect(page.getByRole("navigation", { name: "Minha conta" }).getByRole("link", { name: "Privacidade" })).toHaveAttribute("aria-current", "page");
    const t0 = Date.now() - 1000;
    await page.locator("#baixar-dados button").first().click();
    const code = codeOf(await mailFor(email, t0, "Código para baixar os seus dados na Infinity"));
    await page.locator('#baixar-dados-codigo input[name="codigo"]').fill(code);
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator('#baixar-dados-codigo button[name="formato"][value="txt"]').click()]);
    expect(download.suggestedFilename()).toMatch(/^seus-dados-infinity-\d{4}-\d{2}-\d{2}\.txt$/);
    const body = readFileSync(await download.path(), "utf8");
    expect(body).toContain("SEUS DADOS NA INFINITY TECHNOLOGY");
    expect(body).toContain(`E-mail: ${email}`);
    expect(body).toContain("pedido pelo atendimento");                                  // o completo, com as anotações, é pelo atendimento
    await mailFor(email, t0, "Você baixou os seus dados na Infinity");
    await ctx.close();
  });

  test("trocar o e-mail com os dois códigos; o antigo recebe o 'não fui eu', que desfaz e derruba a sessão", async ({ browser }) => {
    const old = `antigo.${Date.now()}@exemplo.com`; const neu = `novo.${Date.now()}@exemplo.com`;
    const { ctx, page } = await newAccount(browser, old);
    await privacy(page);
    const form = page.locator("#trocar-email");
    const t0 = Date.now() - 1000;
    await form.locator('input[name="novo-email"]').fill(neu);
    await form.locator('button[type="submit"], button:not([type])').first().click();
    const cur = codeOf(await mailFor(old, t0, "Pedido para trocar o e-mail da sua conta Infinity"));
    const nw = codeOf(await mailFor(neu, t0, "Confirme seu novo e-mail na Infinity"));
    await form.locator('input[name="codigo-atual"]').fill(cur);
    await form.locator('input[name="codigo-novo"]').fill(nw);
    await form.locator('button:has-text("Trocar e-mail")').click();
    await expect(page.getByRole("status").filter({ hasText: `o e-mail da sua conta agora é ${neu}` })).toBeVisible();
    // "não fui eu" pelo link do e-mail ANTIGO, em outro navegador, sem entrar
    const revert = linkOf(await mailFor(old, t0, "O e-mail da sua conta Infinity foi trocado"), "/conta/nao-fui-eu");
    const other = await browser.newContext({ locale: "pt-BR" }); const o = await other.newPage();
    await o.goto(revert);
    await o.locator("#nao-fui-eu button").click();
    await expect(o.getByRole("status")).toContainText("desfizemos a troca");
    await other.close();
    await page.goto("/minha-conta"); await expect(page).toHaveURL(/\/entrar/);          // todas as sessões caíram
    await ctx.close();
  });

  test("excluir a conta: código + EXCLUIR → marcada para 7 dias; o link do e-mail cancela sem entrar (celular)", async ({ browser }) => {
    const email = `excluir.${Date.now()}@exemplo.com`;
    const { ctx, page } = await newAccount(browser, email, { width: 390, height: 844 });
    await privacy(page);
    const form = page.locator("#excluir-conta");
    const t0 = Date.now() - 1000;
    await form.locator("button").first().click();
    const code = codeOf(await mailFor(email, t0, "Código para excluir sua conta na Infinity"));
    await form.locator('input[name="codigo"]').fill(code);
    await form.locator('input[name="confirmar"]').fill("excluir");
    await form.locator('button:has-text("Excluir minha conta em 7 dias")').click();
    await expect(form.getByRole("alert")).toContainText("Digite EXCLUIR");
    await form.locator('input[name="confirmar"]').fill("EXCLUIR");
    await form.locator('button:has-text("Excluir minha conta em 7 dias")').click();
    await expect(page.locator("#cancelar-exclusao")).toContainText("está marcada para");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);   // sem rolagem lateral no celular
    const cancel = linkOf(await mailFor(email, t0, "Recebemos seu pedido de exclusão da conta"), "/conta/cancelar-exclusao");
    const other = await browser.newContext({ locale: "pt-BR" }); const o = await other.newPage();
    await o.goto(cancel);
    await o.locator("#cancelar-exclusao-link button").click();
    await expect(o.getByRole("status")).toContainText("a exclusão foi cancelada");
    await other.close();
    await privacy(page);
    await expect(page.locator("#excluir-conta")).toBeVisible();
    await expect(page.locator("#cancelar-exclusao")).toHaveCount(0);
    await ctx.close();
  });
});
