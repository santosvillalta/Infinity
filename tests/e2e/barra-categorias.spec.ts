/**
 * A linha de categorias do topo, no computador, quando não cabe na janela: sem a barra cinza do Windows, e ainda rolável pela roda do
 * mouse e pelo teclado. A linha é completada na tela com nomes de exemplo (o banco de teste tem poucas categorias com produto).
 */
import { expect, test, type Page } from "@playwright/test";

// como o Chrome do Windows: barra de rolagem à mostra (o navegador de teste a esconde por padrão)
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const NOMES = ["Acessórios", "Cabos", "Componentes eletrônicos", "Conectores", "Controladoras", "Fontes", "Instalação", "Insumos de manutenção", "Kits de manutenção", "Módulos / PCB", "Painéis LED", "Processadoras", "Outros"];
const FOTOS = process.env.E2E_SHOTS_DIR;

async function abrir(page: Page, width: number) {
  await page.setViewportSize({ width, height: 700 });
  await page.goto("/c");
  await page.waitForLoadState("networkidle");
  const linha = page.getByRole("navigation", { name: "Categorias" });
  await expect(linha).toBeVisible();
  await linha.evaluate((nav, nomes) => {
    const base = nav.querySelector("a")!;
    const ja = Array.from(nav.querySelectorAll("a"), (a) => a.textContent);
    for (const nome of nomes.filter((n) => !ja.includes(n))) { const a = base.cloneNode(true) as HTMLAnchorElement; a.textContent = nome; nav.appendChild(a); }
  }, NOMES);
  return linha;
}
const andou = (linha: ReturnType<Page["getByRole"]>) => linha.evaluate((n) => n.scrollLeft);

for (const width of [1024, 1190, 1366]) {
  for (const tema of ["light", "dark"] as const) {
    test(`${width} px, ${tema === "light" ? "claro" : "escuro"}: sem barra; a roda e o teclado chegam à última categoria`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: tema });
      const linha = await abrir(page, width);
      expect(await linha.evaluate((n) => n.scrollWidth > n.clientWidth), "a linha tem de sobrar para o teste valer").toBe(true);
      if (FOTOS) await page.screenshot({ path: `${FOTOS}/topo-${width}-${tema === "light" ? "claro" : "escuro"}.png`, clip: { x: 0, y: 0, width, height: 150 } });
      expect(await linha.evaluate((n) => (n as HTMLElement).offsetHeight - n.clientHeight), "altura ocupada pela barra").toBe(0);

      await linha.hover();
      await page.mouse.wheel(0, 300);
      await expect.poll(() => andou(linha)).toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY), "a página não anda junto").toBe(0);
      await page.mouse.wheel(0, -5000);
      await expect.poll(() => andou(linha)).toBe(0);

      const ultima = linha.getByRole("link").last();
      await ultima.focus();
      await expect(ultima).toBeInViewport({ ratio: 1 });
    });
  }
}

test("na ponta da linha a roda volta a rolar a página", async ({ page }) => {
  const linha = await abrir(page, 1190);
  await linha.evaluate((n) => { n.scrollLeft = n.scrollWidth; });
  await linha.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
