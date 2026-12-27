import { expect, test, type Page } from "@playwright/test";
import { E2E_STAFF } from "../../scripts/e2e/accounts";
import { staffLogin } from "./helpers/staff-login";

/** R-227 (PR A): arquivados numa aba própria, com "Voltar para a lista" (docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md).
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
      await expect(page.getByRole("button", { name: /Excluir/ })).toHaveCount(0);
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
  });
}
