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

for (const vp of [{ width: 1024, height: 768 }, { width: 1366, height: 768 }, { width: 1440, height: 800 }]) {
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

    test("ao rolar: a caixa inteira nunca fica com o topo cortado e, em QUALQUER posição, há exatamente um par de botões visível (o da caixa inteira ou o da compacta; nunca os dois)", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      let inteira = 0, compacta = 0, primeiraComBotoes = -1, caudaSobCompacta = 0;
      for (let y = 0; y <= 2300; y += 50) {
        await page.evaluate((top) => window.scrollTo(0, top), y); await page.waitForTimeout(120);
        const m = await medidas(page);
        expect(m.position, "a caixa inteira não cola quando não cabe (nada de top negativo)").toBe("static");
        const par = await page.evaluate(() => {
          const hb = Math.max(0, document.querySelector("header")!.getBoundingClientRect().bottom); const vh = innerHeight;
          const visivel = (r: DOMRect) => r.top >= hb - 0.5 && r.bottom <= vh + 0.5;               // botão INTEIRO na área visível (abaixo do cabeçalho)
          const q = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
          const bi = [q("comprar-agora"), q("adicionar-carrinho")], bc = [q("comprar-agora-compacta"), q("adicionar-carrinho-compacta")];
          return { inteira: bi.every((r) => r && visivel(r)), compacta: bc.every((r) => r && visivel(r)), nCompacta: bc.filter(Boolean).length };
        });
        expect(par.inteira && par.compacta, `scrollY ${y}: dois pares de botões ao mesmo tempo`).toBe(false);
        if (primeiraComBotoes < 0 && par.inteira) primeiraComBotoes = y;
        // depois que os botões da caixa inteira chegaram à tela, TODA posição tem um par visível (inteira, ou compacta quando eles saem por cima)
        if (primeiraComBotoes >= 0) expect(par.inteira || par.compacta, `scrollY ${y}: nenhum par de botões na tela`).toBe(true);
        if (par.compacta) {
          compacta++;
          expect(m.compact!.top, `scrollY ${y}: topo da compacta acima do cabeçalho`).toBeGreaterThanOrEqual(m.headerBottom - 1);
          expect(m.compact!.top).toBeLessThanOrEqual(m.headerBottom + 17);
          for (const [t, bo] of [[m.compact!.buyTop, m.compact!.buyBottom], [m.compact!.addTop, m.compact!.addBottom]]) { expect(t).toBeGreaterThanOrEqual(m.headerBottom); expect(bo).toBeLessThanOrEqual(m.vh); }
          expect(m.compact!.nomeLinhas).toBe(1);                                // nome em 1 linha com reticências
          if (m.boxBottom > m.compact!.bottom + 40) caudaSobCompacta++;          // a parte de baixo da caixa inteira (sem botões) aparece embaixo dela
        } else { inteira++; expect(par.nCompacta, "sem botões da caixa inteira à mostra só a compacta pode aparecer").toBe(0); }
      }
      expect(inteira, "houve posições só com a caixa inteira").toBeGreaterThan(0);
      expect(compacta, "houve posições com a compacta").toBeGreaterThan(0);
      expect(caudaSobCompacta, "a compacta aparece enquanto a parte de baixo da caixa inteira ainda está na tela (sem trecho sem botões)").toBeGreaterThan(0);
      expect(primeiraComBotoes, "os botões da caixa inteira chegam à tela rolando").toBeGreaterThanOrEqual(0);
      // cabendo ou não, os dois botões da caixa inteira sempre se alcançam rolando e ficam inteiros e clicáveis
      for (const id of ["comprar-agora", "adicionar-carrinho"]) {
        const b = page.getByTestId(id);
        await b.scrollIntoViewIfNeeded();
        await expect(b).toBeInViewport({ ratio: 1 });
        await expect(b).toBeEnabled();
      }
    });

    test("o espaço reservado da compacta não pega clique nem tapa o topo da caixa (pointer-events none)", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200);
      const dentro = await page.evaluate(() => { const h = document.querySelector('[data-testid="caixa-compra"] h1')!.getBoundingClientRect();
        const el = document.elementFromPoint(h.left + 20, h.top + h.height / 2); return el?.closest("h1") !== null; });
      expect(dentro, "o título recebe o clique (o slot não está na frente)").toBe(true);
    });

    test("teclado: o item focado na parte de baixo da caixa não fica escondido atrás da compacta", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      await page.evaluate(() => window.scrollTo(0, 1000)); await page.waitForTimeout(300);
      await expect(page.getByTestId("caixa-compacta")).toBeVisible();
      await page.locator("summary", { hasText: "Frete e prazo" }).focus(); await page.waitForTimeout(250);
      const r = await page.evaluate(() => { const a = document.activeElement!.getBoundingClientRect(); const c = document.querySelector('[data-testid="caixa-compacta"]')!.getBoundingClientRect(); return { top: a.top, cBottom: c.bottom, vh: innerHeight, bottom: a.bottom }; });
      expect(r.top, "o item focado fica abaixo da compacta").toBeGreaterThanOrEqual(r.cBottom - 1);
      expect(r.bottom).toBeLessThanOrEqual(r.vh);
    });

    /** pack de 500 × 2 pacotes (como o pick500x2 do comprar-agora.spec): prova que a compacta manda a ESCOLHA atual, não os valores padrão */
    async function escolhe500x2(page: Page) {
      await page.getByRole("radio", { name: /^500 unidades/ }).check();
      preco1Pacote = await precoEstavel(page);
      await page.getByRole("button", { name: "Aumentar" }).click();
      await expect(page.getByLabel("Quantidade de pacotes")).toHaveValue("2");
    }
    const precoDaCompacta = (page: Page) => page.evaluate(() => document.querySelector('[data-testid="caixa-compacta"] p.tabular-nums')?.textContent?.trim() ?? "");
    /** o preço da caixa inteira depois que parou de mudar (o servidor responde ao pack escolhido) */
    const precoEstavel = async (page: Page) => { let ant = ""; await expect.poll(async () => { const p = await precoDaCaixa(page); const ok = p !== "" && p === ant; ant = p; return ok; }, { intervals: [500], timeout: 15_000 }).toBe(true); return ant; };
    /** preço de 500 × 1, lido (estável) logo depois de escolher o pack: o intermediário que NÃO vale para 500 × 2 */
    let preco1Pacote = "";
    async function precoFinal2Pacotes(page: Page) {
      await expect.poll(async () => { const a = await precoDaCaixa(page), b = await precoDaCompacta(page); return a !== "" && a === b && a !== preco1Pacote; }, { timeout: 15_000 }).toBe(true);
      const a = await precoDaCaixa(page); await page.waitForTimeout(600);               // estável: o servidor não mudou o valor de novo
      expect(await precoDaCaixa(page)).toBe(a);
      return a;
    }
    const precoDaCaixa = (page: Page) => page.evaluate(() => document.querySelector('[data-testid="caixa-compra"] span[class*="2.4rem"]')?.textContent?.trim() ?? "");

    test("a compacta mostra e manda a MESMA escolha: pack de 500 × 2 — texto e preço iguais aos da caixa inteira e o carrinho recebe 500 unidades × 2; sem ids nem testids repetidos", async ({ page }) => {
      await open(page); await simulaPcbP29(page); await escolhe500x2(page);
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      const compacta = page.getByTestId("caixa-compacta");
      await expect(compacta).toBeVisible();
      // o preço do servidor chega DEPOIS do clique no pack/quantidade (primeiro 500 × 1, depois 500 × 2): espera os dois preços ficarem iguais,
      // preenchidos, DIFERENTES do de 500 × 1 (lido em escolhe500x2) e estáveis, só então compara
      const precoInteira = await precoFinal2Pacotes(page);
      expect(precoInteira).toMatch(/R\$/);
      await expect(compacta).toContainText(/2 pacotes de 500 unidades/);
      await expect(compacta).toContainText(precoInteira);
      expect(await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return ids.length - new Set(ids).size; }), "ids repetidos").toBe(0);
      await expect(page.getByTestId("comprar-agora")).toHaveCount(1);
      await expect(page.getByTestId("comprar-agora-compacta")).toHaveCount(1);
      await page.getByTestId("adicionar-carrinho-compacta").click();
      await expect(compacta.getByText(/Adicionado/)).toBeVisible();
      await page.goto("/carrinho");
      const linha = page.getByRole("listitem").filter({ hasText: "Pixel/lâmpada LED P3.9 outdoor" });
      await expect(linha).toHaveCount(1);
      await expect(linha).toContainText(/Pack:\s*500 unidades/);
      await expect(linha).toContainText(/Total físico:\s*1\.000 unidades/);
    });

    test("'Comprar agora' da compacta leva ao checkout com o mesmo pack e quantidade (500 × 2 no carrinho)", async ({ page }) => {
      await open(page); await simulaPcbP29(page); await escolhe500x2(page);
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      await page.getByTestId("comprar-agora-compacta").click();
      await page.waitForURL(/\/checkout\?via=comprar-agora/);
      await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible();
      await page.goto("/carrinho");
      const linha = page.getByRole("listitem").filter({ hasText: "Pixel/lâmpada LED P3.9 outdoor" });
      await expect(linha).toContainText(/Pack:\s*500 unidades/);
      await expect(linha).toContainText(/Total físico:\s*1\.000 unidades/);
    });

    test("erro do servidor pela compacta: a mensagem cresce a compacta, o slot acompanha a altura real, só a caixa inteira anuncia (1 alerta) e o foco do teclado não fica atrás dela", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      // simula formulário adulterado (como o comprar-agora.spec): troca a quantidade NO envio; o servidor recusa e devolve a mensagem
      await page.evaluate(() => window.addEventListener("submit", () => {
        (document.querySelector('#form-carrinho input[name="quantity"]') as HTMLInputElement).value = "99999"; }, true));
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      const compacta = page.getByTestId("caixa-compacta");
      const alturaVazia = await compacta.evaluate((n) => n.getBoundingClientRect().height);
      await page.getByTestId("comprar-agora-compacta").click();
      await expect(compacta.getByText(/valor máximo|orçamento/)).toBeVisible();
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => { const c = document.querySelector('[data-testid="caixa-compacta"]')!.getBoundingClientRect(); const sl = document.querySelector('[data-testid="caixa-compacta-slot"]')!.getBoundingClientRect();
        return { c: c.height, slot: sl.height, alertas: document.querySelectorAll('[role="alert"]').length, vivas: document.querySelectorAll("[aria-live]").length, naCompacta: document.querySelectorAll('[data-testid="caixa-compacta"] [role="alert"], [data-testid="caixa-compacta"] [aria-live]').length }; });
      expect(m.c, "a mensagem aumenta a compacta").toBeGreaterThan(alturaVazia);
      expect(m.slot, "o slot acompanha a altura REAL da compacta").toBeGreaterThanOrEqual(m.c - 1);
      expect(m.naCompacta, "a compacta não anuncia (a caixa inteira é quem anuncia)").toBe(0);
      expect(m.alertas, "um alerta só").toBe(1);
      // teclado: item da cauda da caixa fica abaixo da compacta (que agora é mais alta), não atrás dela
      await page.keyboard.press("Tab");                                       // a pessoa usa o TECLADO (o foco do clique do mouse não rola a página; r245-b)
      await page.locator("summary", { hasText: "Frete e prazo" }).focus(); await page.waitForTimeout(250);
      const r = await page.evaluate(() => { const a = document.activeElement!.getBoundingClientRect(); const c = document.querySelector('[data-testid="caixa-compacta"]')!.getBoundingClientRect(); return { top: a.top, cBottom: c.bottom }; });
      expect(r.top, "o item focado fica abaixo da compacta com a mensagem").toBeGreaterThanOrEqual(r.cBottom - 1);
    });

    test("mouse perto da transição da compacta: o 1º clique em 'Comprar agora' envia a compra (a página não anda entre apertar e soltar)", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      // botão logo abaixo do cabeçalho, dentro dos 16 px de respiro (a compacta ainda escondida): é onde o foco do clique rolava a página
      await page.evaluate(() => { const hb = document.querySelector("header")!.getBoundingClientRect().bottom;
        window.scrollBy(0, document.querySelector('[data-testid="comprar-agora"]')!.getBoundingClientRect().top - hb - 4); });
      await page.waitForTimeout(400);
      await expect(page.getByTestId("caixa-compacta")).toHaveCount(0);
      const box = (await page.getByTestId("comprar-agora").boundingBox())!;
      const y0 = await page.evaluate(() => scrollY);
      await page.mouse.move(box.x + box.width / 2, box.y + 4);                       // perto da borda de cima do botão
      await page.mouse.down(); await page.waitForTimeout(250);                       // o foco do mouse vem aqui; a rolagem (se houvesse) acontece aqui
      expect(await page.evaluate(() => scrollY), "a página não anda com o foco do mouse").toBe(y0);
      await page.mouse.up();
      await page.waitForURL(/\/checkout\?via=comprar-agora/, { timeout: 15_000 });   // 1º clique já enviou a compra
    });

    test("teclado: item focado atrás do cabeçalho (compacta escondida) é rolado para baixo dele — Shift+Tab de 'Comprar agora' para a quantidade; Tab da compacta para o pack", async ({ page }) => {
      await open(page); await simulaPcbP29(page);
      // botões logo abaixo do cabeçalho (compacta ainda escondida); a quantidade, ~60 px acima, fica atrás do cabeçalho
      await page.evaluate(() => { const hb = document.querySelector("header")!.getBoundingClientRect().bottom;
        window.scrollBy(0, document.querySelector('[data-testid="comprar-agora"]')!.getBoundingClientRect().top - hb - 6); });
      await page.waitForTimeout(300);
      await expect(page.getByTestId("caixa-compacta")).toHaveCount(0);
      await page.getByTestId("comprar-agora").focus();
      await page.keyboard.press("Shift+Tab"); await page.waitForTimeout(300);
      const topo = () => page.evaluate(() => ({ top: document.activeElement!.getBoundingClientRect().top, hb: document.querySelector("header")!.getBoundingClientRect().bottom, vh: innerHeight, bottom: document.activeElement!.getBoundingClientRect().bottom }));
      let t = await topo();
      expect(t.top, "item focado atrás do cabeçalho").toBeGreaterThanOrEqual(t.hb - 1);
      expect(t.bottom).toBeLessThanOrEqual(t.vh);
      // da compacta (à mostra mais abaixo) para o rádio do pack, que está lá em cima da caixa inteira
      await page.evaluate(() => window.scrollTo(0, 1700)); await page.waitForTimeout(300);
      await page.getByTestId("adicionar-carrinho-compacta").focus();
      await page.keyboard.press("Tab"); await page.waitForTimeout(300);
      t = await topo();
      expect(t.top, "depois de sair da compacta o foco não fica atrás do cabeçalho").toBeGreaterThanOrEqual(t.hb - 1);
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
