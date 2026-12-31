import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/**
 * R-237 P3 (docs/03-funcionalidades/PRECO_DO_ENVIO_NO_PEDIDO.md): quadro "Preço do envio no Melhor Envio" no pedido. Alvo: a prévia de
 * scripts/e2e/prepare-stage25.ts (cliente FICTÍCIO; A = enviado, D = entregue). Sem chave (o normal), a consulta responde "não está
 * conectado". Com `E2E_FAKE_CARRIER=1` o alvo é a prévia com a transportadora FALSA (scripts/e2e/fake-melhorenvio.cjs) e a tabela aparece.
 * Nenhuma das duas formas fala com o Melhor Envio.
 */
const fixture = (arg: string) => JSON.parse(execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "--tsconfig", "tsconfig.json", "scripts/e2e/prepare-stage25.ts", arg],
  { env: process.env, encoding: "utf8" }).trim().split("\n").pop()!) as Record<string, string | number>;
let MAPA: Record<string, string | number> = {};
test.beforeAll(() => { MAPA = fixture("--json"); expect(MAPA?.A, "rode scripts/e2e/prepare-stage25.ts antes").toBeTruthy(); });

const FAKE = process.env.E2E_FAKE_CARRIER === "1";
const OUT = process.env.E2E_SHOTS_DIR;

async function abrirPedido(page: Page, numero: number) {
  // busca por número (a lista tem 25 por página e, na CI, já traz muitos pedidos de outros testes): não depende da posição
  await page.goto(`/admin/pedidos?q=${numero}`);
  await page.getByRole("link", { name: `#${numero}`, exact: true }).first().click();
  await page.waitForURL(/\/admin\/pedidos\/[0-9a-f-]{36}/);
}

for (const [nome, viewport] of [["computador", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test.describe(nome, () => {
    test.use({ viewport });

    test("pedido com envio a preparar: caixa preenchida, outra caixa, consulta só no clique", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirPedido(page, Number(MAPA.A));
      const quadro = page.getByRole("region", { name: "Preço do envio no Melhor Envio" });
      await expect(quadro).toBeVisible({ timeout: 60_000 });
      await expect(quadro.getByText(/nada é comprado/)).toBeVisible();
      await expect(quadro.getByLabel("Peso (g)")).toHaveValue(/^\d+$/);
      await expect(quadro.getByRole("status")).toBeEmpty();

      await quadro.getByRole("button", { name: "+ Outra caixa" }).click();
      await expect(quadro.getByLabel("Peso (g)")).toHaveCount(2);
      await quadro.getByRole("button", { name: "Ver preços" }).click();
      await expect(quadro.getByRole("status")).toContainText("da caixa 2");
      await quadro.getByRole("button", { name: "Remover caixa 2" }).click();
      await expect(quadro.getByRole("status")).toBeEmpty();

      // B2 da r314: consultar pelo teclado não perde o lugar (nem com Enter no campo, nem no botão)
      const ver = quadro.getByRole("button", { name: "Ver preços" });
      await ver.press("Enter");
      await expect(quadro.getByRole("status")).not.toBeEmpty();
      await expect(ver).toBeFocused();
      const peso = quadro.getByLabel("Peso (g)");
      await peso.press("Enter");
      await expect(ver).toBeVisible();
      await expect(peso).toBeFocused();
      if (FAKE) {
        await expect(quadro.getByRole("list", { name: "Preços por serviço" }).getByRole("listitem")).toHaveCount(3);
        await expect(quadro.getByText(/O cliente pagou R\$/)).toBeVisible();
        await expect(quadro.getByText(/O valor final é o que o Melhor Envio mostrar/)).toBeVisible();
        if (OUT) await quadro.screenshot({ path: `${OUT}/${nome}-preco-resultado.png` });
      } else {
        await expect(quadro.getByRole("status")).toContainText("não está conectado");
        if (OUT) await quadro.screenshot({ path: `${OUT}/${nome}-preco-sem-conexao.png` });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      if (OUT && FAKE) await page.locator("h2#expedicao").locator("xpath=../../..").screenshot({ path: `${OUT}/${nome}-depois-expedicao.png` });
    });

    test("pedido entregue: o quadro não aparece", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      await abrirPedido(page, Number(MAPA.D));
      await expect(page.getByRole("heading", { name: "Expedição" })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("region", { name: "Preço do envio no Melhor Envio" })).toHaveCount(0);
    });
  });
}
