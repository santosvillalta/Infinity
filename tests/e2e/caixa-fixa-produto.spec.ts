import { expect, test, type Page } from "@playwright/test";

/**
 * Arq 46 — caixa de compra fixa (desktop): o topo NUNCA fica acima do cabeçalho (defeito do dono no PCB-P29, 06e5eabb: ao rolar, o topo da
 * caixa saía da janela e a 1ª linha do título de 3 linhas sumia). Doc: docs/03-funcionalidades/CAIXA_FIXA_PRODUTO.md.
 *
 * O banco de teste não tem produto com título de 3 linhas nem retirada expressa: o teste injeta, só na tela, o título comprido do
 * PCB-P29 e o selo de "Retirada expressa" (mesmas classes do real), como o `longDescription` do comprar-agora faz com a descrição.
 * A caixa observa o próprio tamanho (ResizeObserver), então recalcula sozinha depois da injeção.
 */
const PIXEL = "/p/pixel-led-p3-9-outdoor";
const TITULO_3_LINHAS = "Folha de Reparo PCB / Circuit Paper P2.9 Indoor e Outdoor (Circuit Paper) para Painel de LED – Reparo de Trilha, Pad e Pixel";
const SELO = "Retirada expressa em SP, região do Jabaquara: pronto em até 60 min";

async function open(page: Page) { await page.goto(PIXEL); await page.waitForLoadState("networkidle"); }   // clique só depois da hidratação

/** simula o PCB-P29: título de 3 linhas, selo de retirada expressa acima da quantidade e descrição comprida (a do banco é curta) */
const simulaPcbP29 = (page: Page) => page.evaluate(({ titulo, selo }) => {
  const box = document.querySelector('[data-testid="caixa-compra"]')!;
  box.querySelector("h1")!.textContent = titulo;
  const pill = document.createElement("div"); pill.dataset.testid = "selo-retirada-simulado";
  pill.className = "mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-400 bg-amber-50 px-2.5 py-0.5 text-amber-950 dark:bg-amber-950 dark:text-amber-100";
  pill.textContent = selo;
  box.querySelector(":scope > div.mt-4")!.prepend(pill);
  const s = document.createElement("div"); s.style.height = "2400px"; s.dataset.testid = "descricao-longa-simulada";
  box.parentElement!.previousElementSibling!.appendChild(s);
}, { titulo: TITULO_3_LINHAS, selo: SELO });

/** posições na tela */
const medidas = (page: Page) => page.evaluate(() => {
  const header = document.querySelector("header")!; const box = document.querySelector('[data-testid="caixa-compra"]')!;
  const h1 = box.querySelector("h1")!; const add = document.querySelector('[data-testid="adicionar-carrinho"]')!; const buy = document.querySelector('[data-testid="comprar-agora"]')!;
  const lh = parseFloat(getComputedStyle(h1).lineHeight);
  return { headerBottom: Math.max(0, header.getBoundingClientRect().bottom), boxTop: box.getBoundingClientRect().top, position: getComputedStyle(box).position,
    inlinePosition: (box as HTMLElement).style.position, boxBottom: box.getBoundingClientRect().bottom, h1Lines: Math.round(h1.getBoundingClientRect().height / lh),
    lineClamp: getComputedStyle(h1).getPropertyValue("-webkit-line-clamp"), h1Cortado: h1.scrollHeight > h1.clientHeight + 1, buyTop: buy.getBoundingClientRect().top, addBottom: add.getBoundingClientRect().bottom, vh: innerHeight };
});

for (const vp of [{ width: 1366, height: 768 }, { width: 1440, height: 800 }]) {
  test.describe(`caixa de compra fixa — ${vp.width}×${vp.height}, título de 3 linhas e retirada expressa`, () => {
    test.use({ viewport: vp });

    test("o título dentro da caixa fica em 2 linhas (o texto inteiro continua no DOM e no title)", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      const m = await medidas(page);
      expect(m.h1Lines).toBeLessThanOrEqual(2);
      expect(m.lineClamp).toBe("2");
      expect(m.h1Cortado).toBe(true);                                         // o texto tinha mais linhas: o limite está valendo de verdade
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(TITULO_3_LINHAS);   // o DOM mantém o nome inteiro
      expect(await page.getByRole("heading", { level: 1 }).getAttribute("title")).not.toBeNull();
    });

    test("ao rolar, o topo da caixa nunca fica acima do cabeçalho e os botões de compra continuam alcançáveis", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      let colada = 0, solta = 0;
      for (const y of [0, 200, 500, 800, 1100, 1400]) {
        await page.evaluate((top) => window.scrollTo(0, top), y); await page.waitForTimeout(250);
        const m = await medidas(page);
        if (m.inlinePosition === "static") {
          solta++;                                                            // não coube: rola com a página (sem top negativo)
          expect(m.position).toBe("static");
        } else {
          colada++;
          expect(m.boxTop, `scrollY ${y}: topo da caixa acima do cabeçalho`).toBeGreaterThanOrEqual(m.headerBottom - 1);
          expect(m.buyTop, `scrollY ${y}: "Comprar agora" fora da tela`).toBeGreaterThanOrEqual(m.headerBottom - 1);
          expect(m.addBottom, `scrollY ${y}: "Adicionar ao carrinho" fora da tela`).toBeLessThanOrEqual(m.vh + 1);
        }
      }
      expect(colada + solta).toBe(6);
      // cabendo ou não, os dois botões sempre se alcançam rolando e ficam inteiros e clicáveis
      for (const id of ["comprar-agora", "adicionar-carrinho"]) {
        const b = page.getByTestId(id);
        await b.scrollIntoViewIfNeeded();
        await expect(b).toBeInViewport({ ratio: 1 });
        await expect(b).toBeEnabled();
      }
    });

    test("no alto da página o título aparece inteiro dentro da janela (sem corte no topo)", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250);
      const m = await medidas(page);
      expect(m.boxTop).toBeGreaterThanOrEqual(0);
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
    });
  });
}

test.describe("caixa de compra fixa — 1920×1080: o essencial cabe, então continua grudada (comportamento de antes)", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test("gruda logo abaixo do cabeçalho, com os dois botões na tela, em todas as posições de rolagem", async ({ page }) => {
    await open(page); await simulaPcbP29(page);
    for (const y of [500, 900, 1300]) {
      await page.evaluate((top) => window.scrollTo(0, top), y); await page.waitForTimeout(250);
      const m = await medidas(page);
      expect(m.inlinePosition, `scrollY ${y}: devia estar grudada`).not.toBe("static");
      expect(m.position).toBe("sticky");
      expect(m.boxTop).toBeGreaterThanOrEqual(m.headerBottom - 1);
      expect(m.boxTop).toBeLessThanOrEqual(m.headerBottom + 20);               // logo abaixo do cabeçalho (o respiro é de 16 px)
      expect(m.buyTop).toBeGreaterThanOrEqual(m.headerBottom);
      expect(m.addBottom).toBeLessThanOrEqual(m.vh);
    }
  });
});

test.describe("celular — sem mudança", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("o título não é limitado e a caixa não gruda", async ({ page }) => {
    await open(page); await simulaPcbP29(page);
    const m = await medidas(page);
    expect(m.lineClamp).toBe("none");
    expect(m.h1Lines).toBeGreaterThanOrEqual(3);
    expect(m.position).toBe("static");
    expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, 390)).toBe(true);
  });
});
