import { expect, test, type Page } from "@playwright/test";

/**
 * Arq 46 — caixa de compra fixa (desktop): o topo NUNCA fica acima do cabeçalho (defeito do dono no PCB-P29, 06e5eabb: ao rolar, o topo da
 * caixa saía da janela e a 1ª linha do título de 3 linhas sumia). Opção B escolhida pelo dono (07/12/2026): quando a caixa inteira não cabe na
 * tela, ela rola normal e, DEPOIS que sai por cima, aparece a versão COMPACTA (nome, preço, escolha, 2 botões) colada sob o cabeçalho; onde
 * cabe (1920×1080) nada muda. Doc: docs/03-funcionalidades/CAIXA_FIXA_PRODUTO.md.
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
    lineClamp: getComputedStyle(h1).getPropertyValue("-webkit-line-clamp"), h1Cortado: h1.scrollHeight > h1.clientHeight + 1, buyTop: buy.getBoundingClientRect().top, addBottom: add.getBoundingClientRect().bottom, vh: innerHeight,
    compact: (() => { const c = document.querySelector('[data-testid="caixa-compacta"]'); if (!c) return null; const r = c.getBoundingClientRect();
      const b = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect(); const cb = b("comprar-agora-compacta"), ab = b("adicionar-carrinho-compacta");
      const nome = c.querySelector("p")!; return { top: r.top, bottom: r.bottom, buyTop: cb.top, buyBottom: cb.bottom, addTop: ab.top, addBottom: ab.bottom, nomeLinhas: Math.round(nome.getBoundingClientRect().height / parseFloat(getComputedStyle(nome).lineHeight)) }; })() };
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

    test("ao rolar: a caixa inteira nunca fica com o topo cortado e, quando ela sai da tela, a compacta cola sob o cabeçalho com os 2 botões visíveis (nunca as duas juntas)", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      let inteira = 0, compacta = 0;
      for (const y of [0, 150, 400, 700, 1000, 1200, 1400, 1700, 2000, 2300]) {
        await page.evaluate((top) => window.scrollTo(0, top), y); await page.waitForTimeout(250);
        const m = await medidas(page);
        expect(m.position, "a caixa inteira não cola quando não cabe (nada de top negativo)").toBe("static");
        const folga = 16;                                                      // o respiro entre o cabeçalho e a compacta
        if (m.compact) {
          compacta++;
          expect(m.boxBottom, `scrollY ${y}: a compacta só aparece com a caixa inteira fora da tela`).toBeLessThanOrEqual(m.headerBottom + folga + 1);
          expect(m.compact.top, `scrollY ${y}: topo da compacta acima do cabeçalho`).toBeGreaterThanOrEqual(m.headerBottom - 1);
          expect(m.compact.top).toBeLessThanOrEqual(m.headerBottom + folga + 1);
          for (const [t, bo] of [[m.compact.buyTop, m.compact.buyBottom], [m.compact.addTop, m.compact.addBottom]]) { expect(t).toBeGreaterThanOrEqual(m.headerBottom); expect(bo).toBeLessThanOrEqual(m.vh); }
          expect(m.compact.nomeLinhas).toBe(1);                                // nome em 1 linha com reticências
        } else {
          inteira++;
          expect(m.boxBottom, `scrollY ${y}: sem compacta a caixa inteira ainda tem de estar na tela`).toBeGreaterThan(m.headerBottom + folga);
        }
      }
      expect(inteira, "houve posições só com a caixa inteira").toBeGreaterThan(0);
      expect(compacta, "houve posições com a compacta").toBeGreaterThan(0);
      // cabendo ou não, os dois botões da caixa inteira sempre se alcançam rolando e ficam inteiros e clicáveis
      for (const id of ["comprar-agora", "adicionar-carrinho"]) {
        const b = page.getByTestId(id);
        await b.scrollIntoViewIfNeeded();
        await expect(b).toBeInViewport({ ratio: 1 });
        await expect(b).toBeEnabled();
      }
    });

    test("a compacta usa a mesma compra: 'Adicionar' põe o item no carrinho e 'Comprar agora' leva ao checkout; sem ids nem testids repetidos", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      const compacta = page.getByTestId("caixa-compacta");
      await expect(compacta).toBeVisible();
      expect(await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return ids.length - new Set(ids).size; }), "ids repetidos").toBe(0);
      await expect(page.getByTestId("comprar-agora")).toHaveCount(1);
      await expect(page.getByTestId("comprar-agora-compacta")).toHaveCount(1);
      await page.getByTestId("adicionar-carrinho-compacta").click();
      await expect(compacta.getByText(/Adicionado/)).toBeVisible();
      await page.goto("/carrinho");
      const linha = page.getByRole("listitem").filter({ hasText: "Pixel/lâmpada LED P3.9 outdoor" });
      await expect(linha).toHaveCount(1);
      await expect(linha).toContainText(/Pack:\s*100 unidades/);
    });

    test("'Comprar agora' da compacta leva ao checkout com o mesmo pack e quantidade", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      await page.getByTestId("comprar-agora-compacta").click();
      await page.waitForURL(/\/checkout\?via=comprar-agora/);
      await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible();
    });

    test("'Alterar' volta à caixa inteira, no pack (movimento reduzido: direto), e a compacta some", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page); await simulaPcbP29(page);
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      await page.getByRole("button", { name: "Alterar" }).click();
      await expect(page.getByTestId("caixa-compacta")).toHaveCount(0);
      await expect(page.locator('[data-testid="caixa-compra"] input[name="oferta"]:checked')).toBeFocused();
      await expect(page.locator('[data-testid="caixa-compra"] input[name="oferta"]:checked')).toBeInViewport();
    });

    test("sem foco preso: com o foco na compacta, rolar de volta tira a compacta e o foco vai para o mesmo botão da caixa inteira", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      await page.getByTestId("comprar-agora-compacta").focus();
      await expect(page.getByTestId("comprar-agora-compacta")).toBeFocused();
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
      await expect(page.getByTestId("caixa-compacta")).toHaveCount(0);
      expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("comprar-agora");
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
      expect(m.compact, "cabe: nunca há compacta").toBeNull();
    }
    await expect(page.getByTestId("caixa-compacta-slot")).toHaveCount(0);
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
    await expect(page.getByTestId("caixa-compacta-slot")).toHaveCount(0);
    expect(await page.evaluate((vw) => document.documentElement.scrollWidth <= vw, 390)).toBe(true);
  });
});
