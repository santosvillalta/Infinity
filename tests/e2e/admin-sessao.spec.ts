import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";

/**
 * R-125 (B1 — docs/05-seguranca/R-02_2FA_PAINEL.md §3): a sessão antiga do painel NÃO volta a valer depois que a pessoa troca a
 * senha. Antes da correção, o Auth.js reemitia o JWT com `iat` novo a cada requisição; a regra `passwordChangedAt > iat` só
 * barrava a 1ª requisição da sessão antiga e a 2ª já passava (o painel aparecia de novo para quem tinha roubado a sessão).
 * Conta própria do teste (`sessao@e2e.local`, scripts/e2e/prepare-db.ts): a senha dela muda aqui.
 */
const PESSOA = E2E_STAFF.sessao;

async function entrar(page: Page, password: string) {
  await page.goto("/admin/login");
  await page.getByLabel(/e-mail/i).fill(PESSOA.email);
  await page.getByLabel(/senha/i).fill(password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/admin(\?.*)?$/, { timeout: 120_000 });
  await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
}

/** Fora do painel: tela de login (ou a saída do Auth.js que leva a ela) e nada do painel na tela. */
async function foraDoPainel(page: Page) {
  const destino = new URL(page.url());
  expect(destino.pathname === "/admin/login" || (destino.pathname === "/api/auth/signout" && destino.searchParams.get("callbackUrl") === "/admin/login"),
    `destino inesperado: ${destino.pathname}${destino.search}`).toBe(true);
  await expect(page.getByRole("heading", { name: "Visão geral" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Seções do painel" })).toHaveCount(0);
}

test("R-125: depois que a pessoa troca a senha, a sessão antiga não volta a valer (nem na 2ª requisição)", async ({ browser }) => {
  test.setTimeout(300_000);
  const roubada = await browser.newContext(); const a = await roubada.newPage();
  await entrar(a, PESSOA.password);                                  // a sessão que "alguém roubou"

  const dona = await browser.newContext(); const b = await dona.newPage();
  await entrar(b, PESSOA.password);
  const nova = `Sessao-Nova-${Date.now()}-x!`;
  await b.goto("/admin/trocar-senha");
  await b.getByLabel(/senha atual/i).fill(PESSOA.password);
  await b.getByLabel(/^nova senha/i).fill(nova);
  await b.getByLabel(/confirme a nova senha/i).fill(nova);
  await b.getByRole("button", { name: /trocar|salvar|definir/i }).click();
  await b.waitForURL(/\/admin\/login/, { timeout: 120_000 });

  // a sessão antiga faz DUAS requisições: a 1ª (rota com permissão) e a 2ª (visão geral) — nenhuma pode abrir o painel
  await a.goto("/admin/pedidos");
  await foraDoPainel(a);
  await a.goto("/admin");
  await foraDoPainel(a);
  await a.goto("/admin/pedidos");
  await foraDoPainel(a);

  // a dona entra com a senha nova normalmente
  await entrar(b, nova);
  await roubada.close(); await dona.close();
});
