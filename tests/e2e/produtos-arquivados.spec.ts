import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/** R-227: arquivados numa aba própria, com "Voltar para a lista" (PR A) e "Excluir" (B2) — docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md.
 *  Cria o próprio produto de teste (não mexe nos produtos das outras suítes). Com `SHOTS_DIR` definido, guarda as capturas. */
const SHOTS = process.env.SHOTS_DIR;
const shots = async (page: Page, name: string) => {
  if (!SHOTS) return;
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${SHOTS}/${name}-${scheme === "light" ? "claro" : "escuro"}.png`, fullPage: false, animations: "disabled" });
  }
  await page.emulateMedia({ colorScheme: "light" });
};
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

for (const [nome, viewport, mobile] of [["1366", { width: 1366, height: 800 }, false], ["390", { width: 390, height: 844 }, true]] as const) {
  test.describe(`produtos arquivados — ${nome}`, () => {
    test.use({ viewport, hasTouch: mobile, isMobile: mobile });

    test("arquivado sai da lista, aparece na aba e volta como rascunho", async ({ page }) => {
      const sku = `ARQ-E2E-${nome}-${Date.now()}`;
      const produto = `Peça de teste arquivada ${sku}`;
      await staffLogin(page, E2E_STAFF.admin);
      await page.goto("/admin/produtos/novo");
      await page.getByLabel(/^Nome/).fill(produto);
      await page.getByLabel(/^Código \(SKU\)/).fill(sku);
      await page.getByRole("button", { name: "Criar produto (rascunho)" }).click();
      await page.waitForURL(/\/admin\/produtos\/[0-9a-f-]{36}/);
      page.on("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "Arquivar", exact: true }).click();
      await expect(page.getByText(/Situação alterada para “Arquivado”/)).toBeVisible({ timeout: 20_000 });

      // busca na lista principal que só acha arquivado: avisa e leva à aba
      await page.goto(`/admin/produtos?q=${sku}`);
      await expect(page.getByRole("link", { name: produto })).toHaveCount(0);
      const aviso = page.getByRole("link", { name: "1 resultado em Arquivados" });
      await expect(aviso).toBeVisible();
      await shots(page, `depois-busca-so-arquivado-${nome}`);
      await aviso.click();

      const aba = page.getByRole("navigation", { name: "Listas de produtos" });
      await expect(aba.getByRole("link", { name: /^Arquivados \([1-9]\d*\)$/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: produto })).toBeVisible();
      await expect(page.getByLabel("Situação")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Publicar" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: `Excluir “${produto}”` })).toBeVisible();   // Administrador (R-227 B2)
      await noOverflow(page);
      await shots(page, `depois-aba-arquivados-${nome}`);

      await page.getByRole("button", { name: `Voltar “${produto}” para a lista` }).click();
      await expect(page.getByText(`“${produto}” voltou para a lista como rascunho.`)).toBeVisible({ timeout: 20_000 });
      await expect(page).toHaveURL(/status=archived/);                                   // continua na aba
      await expect(page.getByRole("link", { name: produto })).toHaveCount(0);

      await aba.getByRole("link", { name: "Produtos" }).click();                         // a busca acompanha a troca de aba
      const linha = page.getByRole("row").filter({ hasText: produto });
      await expect(linha).toContainText("Rascunho");
      await noOverflow(page);
      await shots(page, `depois-lista-principal-${nome}`);
    });

    /** Cria, com foto, e arquiva pela tela; `estoque` > 0 faz a exclusão ser recusada. */
    async function arquivadoNaTela(page: Page, sku: string, produto: string, estoque = 0) {
      await page.goto("/admin/produtos/novo");
      await page.getByLabel(/^Nome/).fill(produto);
      await page.getByLabel(/^Código \(SKU\)/).fill(sku);
      await page.getByRole("button", { name: "Criar produto (rascunho)" }).click();
      await page.waitForURL(/\/admin\/produtos\/[0-9a-f-]{36}/);
      const secoes = page.getByRole("navigation", { name: "Seções do produto" });
      await secoes.getByRole("link", { name: "Fotos" }).click();
      const png = await sharp({ create: { width: 600, height: 600, channels: 3, background: "#1d4ed8" } }).png().toBuffer();
      await page.locator('input[type="file"][name="file"]').setInputFiles({ name: "peca.png", mimeType: "image/png", buffer: png });
      await page.getByRole("button", { name: "Enviar foto", exact: true }).click();
      await expect(page.getByText("1 foto enviada.")).toBeVisible({ timeout: 20_000 });
      if (estoque) {
        await secoes.getByRole("link", { name: "Estoque" }).click();
        await page.getByLabel("Quantidade").fill(String(estoque));
        await page.getByLabel("Motivo").fill("teste");
        await page.getByRole("button", { name: "Registrar ajuste" }).click();
        await expect(page.getByText("Entrada registrada.")).toBeVisible({ timeout: 20_000 });
      }
      await secoes.getByRole("link", { name: "Informações" }).click();
      await page.waitForURL(/aba=informacoes/);   // sem isto o clique em Arquivar podia cair na aba que ainda saía
      await page.getByRole("button", { name: "Arquivar", exact: true }).click();
      await expect(page.getByText(/Situação alterada para “Arquivado”/)).toBeVisible({ timeout: 20_000 });
    }

    test("excluir: confirma com foto, nome e código; cancelar não faz nada; com estoque, explica e não exclui", async ({ page }) => {
      test.setTimeout(120_000);
      const base = `${nome}-${Date.now()}`;
      const sku = `EXC-E2E-${base}`; const produto = `Peça de teste para excluir ${sku}`;
      const skuEstoque = `EXC-EST-${base}`; const comEstoque = `Peça de teste com estoque ${skuEstoque}`;
      await staffLogin(page, E2E_STAFF.admin);
      page.on("dialog", (d) => d.accept());
      await arquivadoNaTela(page, sku, produto);
      await arquivadoNaTela(page, skuEstoque, comEstoque, 3);
      await page.goto(`/admin/produtos?status=archived&q=${base}`);
      await noOverflow(page);
      await shots(page, `excluir-aba-${nome}`);

      // confirmação: Cancelar começa com o foco; Cancelar e Esc não excluem
      const excluir = page.getByRole("button", { name: `Excluir “${produto}”` });
      await excluir.click();
      const confirma = page.getByRole("dialog", { name: "Excluir para sempre?" });
      await expect(confirma).toContainText(sku);
      await expect(confirma).toContainText("o código não poderá ser usado em outro produto");
      await expect(confirma.getByRole("button", { name: "Cancelar" })).toBeFocused();
      await expect(confirma.locator("img")).toBeVisible();
      await noOverflow(page);
      await shots(page, `excluir-confirmacao-${nome}`);
      await confirma.getByRole("button", { name: "Cancelar" }).click();
      await expect(confirma).toBeHidden();
      await excluir.click();
      await page.keyboard.press("Escape");
      await expect(confirma).toBeHidden();
      await expect(page.getByRole("link", { name: produto })).toBeVisible();

      // com estoque: o mesmo botão explica, e não há como confirmar
      await page.getByRole("button", { name: `Excluir “${comEstoque}”` }).click();
      const recusa = page.getByRole("dialog", { name: "Não dá para excluir" });
      await expect(recusa).toContainText("ainda tem 3 em estoque");
      await expect(recusa.getByRole("button", { name: "Excluir", exact: true })).toHaveCount(0);
      await shots(page, `excluir-recusa-${nome}`);
      await recusa.getByRole("button", { name: "Fechar" }).click();

      await excluir.click();
      await confirma.getByRole("button", { name: "Excluir", exact: true }).click();
      await expect(page.getByText(`“${produto}” foi excluído.`)).toBeVisible({ timeout: 20_000 });
      await expect(page).toHaveURL(/status=archived/);
      await expect(page.getByRole("link", { name: produto })).toHaveCount(0);
      await expect(page.getByRole("link", { name: comEstoque })).toBeVisible();
      await shots(page, `excluir-feito-${nome}`);
    });

    test("excluir: o Estoque arquiva e volta, mas não vê o botão Excluir", async ({ page }) => {
      await staffLogin(page, E2E_STAFF.estoque);
      await page.goto("/admin/produtos?status=archived");
      await expect(page.getByRole("navigation", { name: "Listas de produtos" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Excluir/ })).toHaveCount(0);
    });
  });
}
