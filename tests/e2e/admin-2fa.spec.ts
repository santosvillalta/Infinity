import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { freshTotp } from "./helpers/staff-login";

/**
 * B1 (R-02) — verificação em duas etapas no navegador (docs/05-seguranca/R-02_2FA_PAINEL.md). Conta própria `admin2fa@e2e.local`
 * (administrador SEM 2FA no início — scripts/e2e/prepare-db.ts): ativação obrigatória com QR/chave e códigos de recuperação, login
 * com código (errado → recusa; certo → entra), recuperação de uso único e reautenticação numa ação crítica (dados da Empresa).
 * Jornada em série: cada passo usa o estado do anterior.
 */
const PESSOA = E2E_STAFF.admin2fa;
let segredo = ""; let recuperacao: string[] = [];

/** Fixture que "envelhece" a reautenticação (sem esperar 5 min de verdade). */
const envelhecerReautenticacao = (email: string) => execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/age-step-up.ts", email],
  { env: process.env, encoding: "utf8" });

async function senha(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" }); const page = await ctx.newPage();
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill(PESSOA.email);
  await page.getByLabel(/senha/i).fill(PESSOA.password);
  await page.getByRole("button", { name: /entrar/i }).click();
  return page;
}

test.describe.serial("2FA do painel — administrador", () => {
  test.setTimeout(300_000);

  test("1º acesso: sem 2FA, o administrador só vê a ativação; QR + chave; confirma com o código; 10 códigos de recuperação uma vez", async ({ browser }) => {
    const page = await senha(browser);
    await page.waitForURL(/\/admin\/seguranca\/ativar/, { timeout: 120_000 });
    await expect(page.getByRole("heading", { name: "Ativar a verificação em duas etapas" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Seções do painel" })).toHaveCount(0);            // nada do painel antes de ativar
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();                              // QR gerado no servidor
    // qualquer rota do painel volta para a ativação
    await page.goto("/admin/pedidos");
    await page.waitForURL(/\/admin\/seguranca\/ativar/);
    await page.getByText("Não consegue escanear? Digite a chave").click();
    segredo = (await page.getByTestId("chave-2fa").innerText()).replace(/\s/g, "");
    expect(segredo).toMatch(/^[A-Z2-7]{32}$/);
    await page.getByLabel("Código de 6 dígitos que aparece no aplicativo").fill(await freshTotp(segredo));
    await page.getByRole("button", { name: "Confirmar e ativar" }).click();
    const painel = page.getByTestId("codigos-recuperacao");
    await expect(painel).toBeVisible();
    recuperacao = (await painel.getByRole("list", { name: "Códigos de recuperação" }).getByRole("listitem").allInnerTexts()).map((x) => x.trim());
    expect(recuperacao).toHaveLength(10);
    for (const c of recuperacao) expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    await expect(page.getByRole("link", { name: "Continuar" })).toHaveCount(0);                          // só depois de confirmar que guardou
    await painel.getByLabel("Guardei os 10 códigos em um lugar seguro.").check();
    await page.getByRole("link", { name: "Continuar" }).click();
    await page.waitForURL(/\/admin(\?.*)?$/);
    await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
    await page.context().close();
  });

  test("login: a senha leva ao código; código errado é recusado; o certo entra", async ({ browser }) => {
    const page = await senha(browser);
    await page.waitForURL(/\/admin\/login\/codigo/, { timeout: 120_000 });
    const certo = await freshTotp(segredo);
    const errado = String((Number(certo) + 1) % 1_000_000).padStart(6, "0");
    await page.getByLabel("Código de 6 dígitos").fill(errado);
    await page.getByRole("button", { name: "Confirmar e entrar" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /Código incorreto/ })).toBeVisible();
    await page.getByLabel("Código de 6 dígitos").fill(certo);
    await page.getByRole("button", { name: "Confirmar e entrar" }).click();
    await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
    await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
    await page.context().close();
  });

  test("recuperação: um código de recuperação entra uma vez; o mesmo de novo não", async ({ browser }) => {
    const page = await senha(browser);
    await page.waitForURL(/\/admin\/login\/codigo/, { timeout: 120_000 });
    await page.getByRole("button", { name: "Usar um código de recuperação" }).click();
    await page.getByLabel("Código de recuperação").fill(recuperacao[0].toUpperCase());
    await page.getByRole("button", { name: "Confirmar e entrar" }).click();
    await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
    await page.context().close();
    const outra = await senha(browser);
    await outra.waitForURL(/\/admin\/login\/codigo/, { timeout: 120_000 });
    await outra.getByRole("button", { name: "Usar um código de recuperação" }).click();
    await outra.getByLabel("Código de recuperação").fill(recuperacao[0]);
    await outra.getByRole("button", { name: "Confirmar e entrar" }).click();
    await expect(outra.getByRole("alert").filter({ hasText: /Código de recuperação incorreto ou já usado/ })).toBeVisible();   // 4ª revisão (B4-4)
    await outra.context().close();
  });

  test("reautenticação: ação crítica (dados da Empresa) volta a pedir o código; sem código recusa; com o código salva", async ({ browser }) => {
    const page = await senha(browser);
    await page.waitForURL(/\/admin\/login\/codigo/, { timeout: 120_000 });
    await page.getByLabel("Código de 6 dígitos").fill(await freshTotp(segredo));
    await page.getByRole("button", { name: "Confirmar e entrar" }).click();
    await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
    await page.goto("/admin/empresa");
    // a tela Empresa tem VÁRIOS formulários com o campo do código (dados da empresa, alertas de segurança e avisos de venda): o teste mira o dos DADOS DA EMPRESA
    const form = page.locator("form", { has: page.locator("#su-empresa") });
    // entrou com código há pouco: o campo aparece sempre (revisão do #69, 8baf75f), mas opcional — "pode enviar sem digitar"
    const campo = form.getByLabel("Código do aplicativo autenticador");
    await expect(campo).toHaveAttribute("data-step-up-required", "false");
    await expect(form.getByText(/Você confirmou com o código há pouco/)).toBeVisible();
    envelhecerReautenticacao(PESSOA.email);
    await page.reload();
    await expect(campo).toHaveAttribute("data-step-up-required", "true");                                 // venceu: obrigatório de novo
    await expect(form.getByText(/Ação crítica: confirme que é você/)).toBeVisible();
    await expect(page.getByTestId("impacto-store.company")).toContainText(/pede o código do aplicativo/);
    await form.getByRole("button", { name: "Salvar dados" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /pede o código de 6 dígitos/ })).toBeVisible();
    await campo.fill(await freshTotp(segredo));
    await form.getByRole("button", { name: "Salvar dados" }).click();
    await expect(page.getByText(/Nada mudou|Salvo:/)).toBeVisible();
    await page.context().close();
  });
});
