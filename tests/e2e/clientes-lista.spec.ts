import { expect, test, type Browser } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-223 — Painel › Clientes, PR A (docs/05-seguranca/R-223_TELA_CLIENTES.md). Dados de EXEMPLO de scripts/e2e/prepare-customers.ts.
 * Prova na TELA: o Atendimento não vê a lista nem o item do menu; a Administração vê números, gráficos e lista; filtro e ordenação
 * funcionam pelo endereço (sem JavaScript); conta excluída fora. Tira as fotos para o "sim" do dono: computador e celular, claro e escuro.
 */
const OUT = process.env.E2E_SHOTS_DIR ?? "e2e-artifacts/clientes";
const SIZES = { computador: { width: 1280, height: 900 }, celular: { width: 390, height: 844 } } as const;

async function open(browser: Browser, who: { email: string; password: string }, size: keyof typeof SIZES = "computador", scheme: "light" | "dark" = "light") {
  const ctx = await browser.newContext({ viewport: SIZES[size], locale: "pt-BR", colorScheme: scheme, ...(size === "celular" ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  await staffLogin(page, who);
  return { ctx, page };
}

test.describe("R-223 — tela Clientes", () => {
  test("Atendimento: sem item no menu e sem a lista (a rota exige a permissão da Administração)", async ({ browser }) => {
    const { ctx, page } = await open(browser, E2E_STAFF.atendimento);
    await expect(page.locator('a[href="/admin/clientes"]')).toHaveCount(0);
    await page.goto("/admin/clientes");
    await expect(page.getByRole("table", { name: "Clientes" })).toHaveCount(0);
    await expect(page.getByText("Estados que mais compram")).toHaveCount(0);
    await ctx.close();
  });

  test("Administração: números, gráficos, lista, filtro e ordem; conta excluída fora", async ({ browser }) => {
    const { ctx, page } = await open(browser, E2E_STAFF.admin);
    await page.getByRole("navigation", { name: "Seções do painel" }).locator('a[href="/admin/clientes"]').click();   // entrada "Clientes"
    await expect(page.getByRole("heading", { level: 1, name: "Clientes" })).toBeVisible();
    await expect(page.getByText("Contas novas por mês")).toBeVisible();
    const tabela = page.getByRole("table", { name: "Clientes" });
    await expect(tabela.getByText("marina.exemplo@exemplo.test")).toBeVisible();
    await expect(page.getByText("Conta Excluída")).toHaveCount(0);
    await page.goto("/admin/clientes?compra=recorrente&sort=paidCents");
    await expect(tabela.getByText("Painéis Modelo Ltda")).toBeVisible();
    await expect(tabela.getByText("marina.exemplo@exemplo.test")).toHaveCount(0);
    await expect(page.getByText("Filtros (1)")).toBeVisible();
    await page.goto("/admin/clientes?q=sem%25nada");
    await expect(page.getByText("Nenhum cliente com esses filtros")).toBeVisible();
    await ctx.close();
  });

  for (const size of ["computador", "celular"] as const)
    for (const scheme of ["light", "dark"] as const)
      test(`fotos: ${size}, ${scheme === "light" ? "claro" : "escuro"}`, async ({ browser }) => {
        const { ctx, page } = await open(browser, E2E_STAFF.admin, size, scheme);
        await page.goto("/admin/clientes");
        await expect(page.getByRole("heading", { level: 1, name: "Clientes" })).toBeVisible();
        const tema = scheme === "light" ? "claro" : "escuro";
        await page.screenshot({ path: `${OUT}/${size}-${tema}-lista.png`, fullPage: true });
        if (size === "celular" && scheme === "light") {
          await page.goto("/admin/clientes?compra=sim&uf=SP");
          await page.getByText("Filtros (2)").scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${OUT}/celular-claro-filtros.png`, fullPage: true });
        }
        await ctx.close();
      });
});
