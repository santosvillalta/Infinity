/**
 * R-243 — cliques seguidos no + e no − do carrinho: o número muda na hora e a loja grava uma vez, no fim. Preço, total e estoque são
 * sempre do servidor; o checkout espera a gravação; recusa e falta de resposta voltam ao número confirmado.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";

const fx = (...a: string[]) => execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/shared-cart-fixture.ts", ...a], { encoding: "utf8" });

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(`R-243 — cliques no + (${nome})`, () => {
    let marca: string;
    let unidade: { sku: string; name: string };
    let pacote: { sku: string; name: string };
    let outra: { sku: string; name: string };
    test.beforeAll(() => {
      marca = `CLQ${nome.slice(0, 3).toUpperCase()}${Date.now().toString(36).toUpperCase()}`;
      ({ unidade, pacote, outra } = JSON.parse(fx("criar", marca).trim().split("\n").at(-1)!));
    });
    test.afterAll(() => { fx("retirar", marca); });

    async function carrinho(browser: Browser, ...skus: string[]) {
      const page = await (await browser.newContext({ viewport })).newPage();
      for (const sku of skus) {
        await page.goto(`/p/${sku.toLowerCase()}`);
        await page.waitForLoadState("networkidle");
        await page.getByRole("button", { name: /Adicionar ao carrinho/ }).first().click();
        await expect(page.getByText(/Adicionado ao carrinho/)).toBeVisible();
      }
      await page.goto("/carrinho");
      await page.waitForLoadState("networkidle");
      return page;
    }
    const mais = (p: Page, n: string) => p.getByRole("button", { name: `Aumentar quantidade de ${n}` });
    const campo = (p: Page, n: string) => p.getByRole("textbox", { name: new RegExp(`^Quantidade (de pacotes )?de ${n}$`) });
    const resumo = (p: Page) => p.locator("#resumo-carrinho");
    const gravacoes = (p: Page) => {
      const n = { total: 0 };
      p.on("request", (r) => { if (r.method() === "POST" && r.headers()["next-action"]) n.total += 1; });
      return n;
    };
    /** no celular a barra fixa só aparece com o resumo fora da tela; com ele visível, o botão é o do resumo */
    const irAoCheckout = async (p: Page) => {
      const barra = p.locator(".st-buybar").getByRole("link", { name: /Checkout/ });
      return (await barra.isVisible()) ? barra : resumo(p).getByRole("link", { name: /Continuar para o checkout/ });
    };

    test("5 cliques seguidos somam 5, com uma gravação; o foco fica no botão", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      const n = gravacoes(p);
      for (let i = 0; i < 5; i++) await mais(p, unidade.name).click();
      await expect(campo(p, unidade.name)).toHaveValue("6");
      await expect(resumo(p).getByText("Atualizando…").first()).toBeVisible();
      await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0, { timeout: 15_000 });
      await expect(resumo(p)).toContainText("R$ 90,00");
      await expect(mais(p, unidade.name)).toBeFocused();
      expect(n.total).toBe(1);
      await p.reload();
      await expect(campo(p, unidade.name)).toHaveValue("6");
      await p.context().close();
    });

    test("cliques e checkout em seguida: o checkout mostra o número novo", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      for (let i = 0; i < 3; i++) await mais(p, unidade.name).click();
      await (await irAoCheckout(p)).click();
      await p.waitForURL(/\/checkout$/, { timeout: 30_000 });
      await expect(p.getByText("4 unidades").first()).toBeAttached();
      await p.context().close();
    });

    test("recusa do servidor: volta ao número confirmado, com a mensagem", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku);
      fx("pausar", unidade.sku);
      try {
        await mais(p, unidade.name).click();
        await mais(p, unidade.name).click();
        await expect(p.getByRole("alert").filter({ hasText: /disponível/ }).first()).toBeVisible({ timeout: 15_000 });
        await expect(campo(p, unidade.name)).toHaveValue("1");
        await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0);
      } finally { fx("reativar", unidade.sku); }
      await p.context().close();
    });

    test("servidor sem resposta: sai do 'Atualizando…', avisa e mostra o que o servidor tem", async ({ browser }) => {
      test.setTimeout(60_000);
      const p = await carrinho(browser, unidade.sku);
      await p.route("**/carrinho", (route) => (route.request().method() === "POST" ? undefined : route.continue()));
      await mais(p, unidade.name).click();
      await expect(resumo(p).getByText("Atualizando…").first()).toBeVisible();
      await expect(p.getByRole("alert").filter({ hasText: "Não foi possível atualizar o carrinho" })).toBeVisible({ timeout: 30_000 });
      await expect(campo(p, unidade.name)).toHaveValue("1");
      await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0);
      await p.context().close();
    });

    test("Remover cancela o que estava pendente", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku, pacote.sku);
      await mais(p, unidade.name).click();
      await p.getByRole("button", { name: `Remover ${unidade.name}` }).click();
      await expect(campo(p, unidade.name)).toHaveCount(0, { timeout: 15_000 });
      await p.waitForTimeout(1_500);
      await p.reload();
      await expect(campo(p, unidade.name)).toHaveCount(0);
      await expect(campo(p, pacote.name)).toHaveValue("1");
      await p.context().close();
    });

    test("duas linhas acima do estoque: um ajuste só", async ({ browser }) => {
      const p = await carrinho(browser, unidade.sku, outra.sku);
      for (const n of [unidade.name, outra.name]) {
        await campo(p, n).fill("9"); await campo(p, n).press("Enter");
        await expect(resumo(p).getByText("Atualizando…")).toHaveCount(0, { timeout: 15_000 });
        await p.waitForLoadState("networkidle");
      }
      fx("estoque", unidade.sku, "3"); fx("estoque", outra.sku, "4");
      try {
        const n = gravacoes(p);
        await p.reload();
        await expect(campo(p, unidade.name)).toHaveValue("3", { timeout: 15_000 });
        await expect(campo(p, outra.name)).toHaveValue("4");
        await expect(p.getByText(/O estoque diminuiu/)).toHaveCount(2);
        expect(n.total).toBe(1);
      } finally { fx("estoque", unidade.sku, "100000"); fx("estoque", outra.sku, "100000"); }
      await p.context().close();
    });
  });
}
