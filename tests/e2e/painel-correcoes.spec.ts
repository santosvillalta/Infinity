import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { fillStepUp, staffLogin } from "./helpers/staff-login";
import { DEFAULT_WARRANTY_TEXT } from "../../config/warranty";

/** Arq 41 (18/11/2026) — correções do painel de produtos (docs/03-funcionalidades/PAINEL_CORRECOES_PRODUTO.md):
 *  Garantia vazia volta ao padrão da loja; renomear a opção de venda mexe só no nome. Com `SHOTS_DIR` definido, guarda as capturas do portfólio. */
const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false }); };
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

async function productId(page: Page) {
  await page.goto("/admin/produtos?q=DH7508");
  const href = await page.getByRole("link", { name: /Receiving card DH7508/ }).first().getAttribute("href");
  return /\/admin\/produtos\/([0-9a-f-]{36})/.exec(href ?? "")![1]!;
}
async function saveInfo(page: Page) {
  await fillStepUp(page);
  await page.getByRole("button", { name: "Salvar informações" }).click();
  await expect(page.getByText("Alterações salvas.")).toBeVisible({ timeout: 20_000 });
}

for (const [nome, viewport, mobile] of [["1440", { width: 1440, height: 900 }, false], ["390", { width: 390, height: 844 }, true]] as const) {
  test.describe(`painel do produto — ${nome}`, () => {
    test.use({ viewport, hasTouch: mobile, isMobile: mobile });

    test("Garantia vazia volta ao texto padrão da loja; o texto antigo some da página", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      const id = await productId(page);
      await page.goto(`/admin/produtos/${id}?aba=informacoes`);
      const garantia = page.getByLabel(/^Garantia/);
      await garantia.fill("Garantia de teste 123");
      await saveInfo(page);
      await page.goto("/p/receiving-card-dh7508");
      await expect(page.getByText("Garantia: Garantia de teste 123")).toBeVisible();

      await page.goto(`/admin/produtos/${id}?aba=informacoes`);
      await expect(page.getByLabel(/^Garantia/)).toHaveValue("Garantia de teste 123");
      await shot(page, `depois-informacoes-garantia-preenchida-${nome}`);
      await page.getByLabel(/^Garantia/).fill("");
      await saveInfo(page);
      await shot(page, `depois-informacoes-garantia-vazia-salva-${nome}`);
      await page.goto(`/admin/produtos/${id}?aba=informacoes`);
      await expect(page.getByLabel(/^Garantia/)).toHaveValue("");                              // era o bug: o texto antigo voltava
      await page.goto("/p/receiving-card-dh7508");
      await expect(page.getByText("Garantia de teste 123")).toHaveCount(0);
      await expect(page.getByText(`Garantia: ${DEFAULT_WARRANTY_TEXT}`)).toBeVisible();      // vazio = texto padrão da loja (config/warranty.ts)
      await shot(page, `depois-loja-garantia-padrao-${nome}`);
      await noOverflow(page);
    });

    test("renomear a opção de venda: só o nome muda (preço e unidades ficam)", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.admin);
      const id = await productId(page);
      await page.goto(`/admin/produtos/${id}?aba=venda`);
      const linha = page.getByRole("row").filter({ has: page.getByText("Renomear") }).first();
      const antes = (await linha.innerText()).replace(/\s+/g, " ");
      const unidades = /Unidades\s*(\d+)/.exec(antes)?.[1];
      await linha.getByText("Renomear").click();
      await shot(page, `depois-venda-renomear-aberto-${nome}`);
      await noOverflow(page);                                                                    // painel em 390 px com o formulário aberto
      const campo = linha.getByLabel(/Novo nome da opção/);
      const novo = `Unidade avulsa ${nome}`;
      await campo.fill(novo);
      await linha.getByRole("button", { name: "Salvar nome" }).click();
      await expect(page.getByText(`Opção renomeada para “${novo}”.`)).toBeVisible();
      const depois = page.getByRole("row").filter({ hasText: novo }).first();
      await expect(depois).toBeVisible();
      if (unidades) await expect(depois).toContainText(unidades);
      await shot(page, `depois-venda-renomeada-${nome}`);
      await page.goto("/p/receiving-card-dh7508");
      await expect(page.getByText(novo).first()).toBeVisible();                                // o nome novo chega à loja
      await noOverflow(page);
    });
  });
}
