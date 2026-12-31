import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-223 — Painel › Clientes, PR B: ficha do cliente (docs/05-seguranca/R-223_TELA_CLIENTES.md §9). Dados de EXEMPLO de
 * scripts/e2e/prepare-customers.ts (mais os de customer-profile-data.ts, criados e apagados aqui). Prova na TELA: só a Administração abre; o nome (no celular, o cartão) abre a ficha; "Voltar para a
 * lista" devolve os mesmos filtros e a mesma posição; o endereço leva só o id; vazios claros. Tira as fotos para o "sim" do dono.
 */
const OUT = process.env.E2E_SHOTS_DIR ?? "e2e-artifacts/clientes-ficha";
const SIZES = { computador: { width: 1280, height: 900 }, celular: { width: 390, height: 844 } } as const;
const dados = (...a: string[]) => execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/customer-profile-data.ts", ...a], { stdio: "pipe" });
// os outros specs criam clientes no mesmo banco: quem este spec procura vem pela BUSCA, nunca pela posição na lista
const PAINEIS = "/admin/clientes?q=paineis.modelo";
const FICHA = /\/admin\/clientes\/[0-9a-f-]{36}$/;

async function open(browser: Browser, who: { email: string; password: string }, size: keyof typeof SIZES = "computador", scheme: "light" | "dark" = "light") {
  const ctx = await browser.newContext({ viewport: SIZES[size], locale: "pt-BR", colorScheme: scheme, ...(size === "celular" ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  await staffLogin(page, who);
  return { ctx, page };
}
const tabela = (page: Page) => page.getByRole("table", { name: "Clientes" });
const nome = (page: Page, n: string) => tabela(page).getByRole("link", { name: n, exact: true });

test.describe("R-223 — ficha do cliente", () => {
  test.beforeAll(() => { dados(); });
  test.afterAll(() => { dados("remover"); });

  test("Atendimento não abre a ficha, nem com o endereço na mão", async ({ browser }) => {
    const admin = await open(browser, E2E_STAFF.admin);
    await admin.page.goto("/admin/clientes?q=carlos.modelo");
    const url = await nome(admin.page, "Carlos Modelo").getAttribute("href");
    await admin.ctx.close();
    const { ctx, page } = await open(browser, E2E_STAFF.atendimento);
    await page.goto(url!);
    await expect(page.getByRole("heading", { name: "Carlos Modelo" })).toHaveCount(0);
    await expect(page.getByText("carlos.modelo@exemplo.test")).toHaveCount(0);
    await ctx.close();
  });

  test("computador: nome abre a ficha com os blocos; Voltar devolve filtros e posição; endereço só com o id", async ({ browser }) => {
    const { ctx, page } = await open(browser, E2E_STAFF.admin);
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.goto("/admin/clientes?q=modelo&sort=name&dir=asc");
    await expect(nome(page, "Painéis Modelo Ltda")).toBeVisible();
    await nome(page, "Painéis Modelo Ltda").scrollIntoViewIfNeeded();
    const antes = await page.evaluate(() => window.scrollY);
    expect(antes).toBeGreaterThan(0);
    await nome(page, "Painéis Modelo Ltda").click();
    await expect(page).toHaveURL(FICHA);
    await expect(page.getByRole("heading", { level: 1, name: "Painéis Modelo Ltda" })).toBeVisible();
    for (const bloco of ["Pedidos", "Produtos que mais comprou", "Linha do tempo", "Contato", "Interesse", "Relacionamento", "Como chegou", "Conta"])
      await expect(page.getByRole("region", { name: bloco, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copiar e-mail" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Abrir WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+$/);
    await expect(page.getByRole("region", { name: "Pedidos", exact: true }).getByRole("link", { name: /^Pedido \d+$/ })).toHaveCount(3);
    await expect(page.getByText("000000000001", { exact: false })).toHaveCount(0); // documento nunca inteiro
    await page.getByRole("link", { name: /Voltar para a lista/ }).click();
    await expect(page).toHaveURL(/\/admin\/clientes\?q=modelo&sort=name&dir=asc$/);
    await expect(nome(page, "Painéis Modelo Ltda")).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(antes);
    await ctx.close();
  });

  test("celular: tocar no cartão (fora do nome) abre a ficha e Voltar volta à mesma posição", async ({ browser }) => {
    const { ctx, page } = await open(browser, E2E_STAFF.admin, "celular");
    await page.goto("/admin/clientes?sort=name&dir=asc");
    const cartao = page.locator("table.adm-tabela tbody tr").last(); // no celular a linha vira cartão; o último obriga a rolar
    const quem = (await cartao.getByRole("link").textContent())!;
    await cartao.scrollIntoViewIfNeeded();
    const antes = await page.evaluate(() => window.scrollY);
    expect(antes).toBeGreaterThan(500);
    const box = (await cartao.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 12);
    await expect(page).toHaveURL(FICHA);
    await expect(page.getByRole("heading", { level: 1, name: quem, exact: true })).toBeVisible();
    await page.getByRole("link", { name: /Voltar para a lista/ }).click();
    await expect(page).toHaveURL(/\/admin\/clientes\?sort=name&dir=asc$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(antes);
    await ctx.close();
  });

  test("sem compra, sem conta e id inexistente", async ({ browser }) => {
    const { ctx, page } = await open(browser, E2E_STAFF.admin);
    await page.goto("/admin/clientes?q=rafael.teste");
    await nome(page, "Rafael Teste").click();
    await expect(page.getByText("Nenhum pedido ainda.")).toBeVisible();
    await expect(page.getByText("Nenhuma compra paga ainda.")).toBeVisible();
    await page.goto("/admin/clientes?q=ana.amostra");
    await nome(page, "Ana Amostra").click();
    await expect(page.getByText("Comprou sem conta:", { exact: false })).toBeVisible();
    await expect(page.getByRole("region", { name: "Contato", exact: true }).getByText("pelo e-mail digitado").first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Pedidos", exact: true }).getByText("feito sem entrar na conta")).toBeVisible();
    await page.goto("/admin/clientes/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { name: "Este registro não existe ou foi removido." })).toBeVisible();
    await ctx.close();
  });

  for (const size of ["computador", "celular"] as const)
    for (const scheme of ["light", "dark"] as const)
      test(`fotos: ${size}, ${scheme === "light" ? "claro" : "escuro"}`, async ({ browser }) => {
        const { ctx, page } = await open(browser, E2E_STAFF.admin, size, scheme);
        const tema = scheme === "light" ? "claro" : "escuro";
        await page.goto(PAINEIS);
        await nome(page, "Painéis Modelo Ltda").click();
        await expect(page.getByRole("heading", { level: 1, name: "Painéis Modelo Ltda" })).toBeVisible();
        await page.screenshot({ path: `${OUT}/${size}-${tema}-ficha.png`, fullPage: true });
        if (scheme === "light") {
          await page.goto("/admin/clientes?q=ana.amostra");
          await nome(page, "Ana Amostra").click();
          await expect(page.getByText("Comprou sem conta:", { exact: false })).toBeVisible();
          await page.screenshot({ path: `${OUT}/${size}-${tema}-ficha-sem-conta.png`, fullPage: true });
          await page.goto("/admin/clientes?q=rafael.teste");
          await nome(page, "Rafael Teste").click();
          await expect(page.getByText("Nenhum pedido ainda.")).toBeVisible();
          await page.screenshot({ path: `${OUT}/${size}-${tema}-ficha-sem-compra.png`, fullPage: true });
          await page.goto("/admin/clientes");
          await expect(tabela(page)).toBeVisible();
          await page.screenshot({ path: `${OUT}/${size}-${tema}-lista.png`, fullPage: true });
        }
        await ctx.close();
      });
});
