/**
 * Arq 46 — caixa de compra fixa: o topo NUNCA fica acima do cabeçalho (defeito do dono no PCB-P29, desktop, produção 06e5eabb).
 * Cenário que reproduz o defeito: tela 1366×768, cabeçalho fixo de 96 px (headBottom 112), título de 3 linhas + retirada expressa +
 * quantidade → essencial de ~835 px. A fórmula antiga `min(headBottom, innerHeight - essencial - 16)` dava -83 (topo cortado).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boxMode, compactShown, essentialFits, stickyTop } from "../product/sticky-box-math";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const base = { headBottom: 112, innerHeight: 768, wholeHeight: 1100 };
/** a fórmula ANTIGA, só para provar que o teste reproduz o defeito */
const antiga = (i: { headBottom: number; innerHeight: number; essentialHeight: number }) => Math.min(i.headBottom, i.innerHeight - i.essentialHeight - 16);

describe("stickyTop — cálculo do top da caixa fixa", () => {
  it("reproduz o defeito: com o essencial maior que a tela, a fórmula antiga dava top NEGATIVO (topo cortado); a nova não gruda", () => {
    const i = { ...base, essentialHeight: 835 };
    expect(antiga(i)).toBeLessThan(0);
    expect(essentialFits(i)).toBe(false);
    expect(stickyTop(i)).toBeNull();
  });

  it("essencial cabe com folga: gruda logo abaixo do cabeçalho (headBottom)", () => {
    expect(stickyTop({ ...base, innerHeight: 900, essentialHeight: 600 })).toBe(112);
    expect(stickyTop({ ...base, innerHeight: 1080, essentialHeight: 700 })).toBe(112);
  });

  it("essencial cabe por pouco: desce só o necessário, mas nunca passa para cima do fim do cabeçalho", () => {
    // altura útil: 768 - 16 (pé) = 752; cabeçalho termina em 96 → o essencial pode ter até 656 px
    const justo = stickyTop({ ...base, essentialHeight: 656 });
    expect(justo).toBe(96);
    expect(justo!).toBeGreaterThanOrEqual(base.headBottom - 16);
    expect(stickyTop({ ...base, essentialHeight: 640 })).toBe(112);
    expect(stickyTop({ ...base, essentialHeight: 650 })).toBe(102);
  });

  it("um pixel além do que cabe: não gruda (nunca um top menor que o fim do cabeçalho)", () => {
    expect(stickyTop({ ...base, essentialHeight: 657 })).toBeNull();
    expect(essentialFits({ ...base, essentialHeight: 656 })).toBe(true);
    expect(essentialFits({ ...base, essentialHeight: 657 })).toBe(false);
  });

  it("varredura: em nenhuma combinação de tela, cabeçalho e essencial o top fica acima do fim do cabeçalho", () => {
    for (const innerHeight of [568, 600, 667, 720, 768, 800, 900, 1080, 1440])
      for (const headBottom of [16, 80, 112, 128])
        for (let essentialHeight = 200; essentialHeight <= 1500; essentialHeight += 7)
          for (const focusLow of [false, true]) {
            const t = stickyTop({ headBottom, innerHeight, essentialHeight, wholeHeight: essentialHeight + 400, focusLow });
            if (t !== null && !focusLow) expect(t, `${innerHeight}/${headBottom}/${essentialHeight}`).toBeGreaterThanOrEqual(headBottom - 16);
            if (t !== null) expect(t).toBeLessThanOrEqual(headBottom);
            if (!essentialFits({ headBottom, innerHeight, essentialHeight, wholeHeight: 0 })) expect(t).toBeNull();
          }
  });

  it("sem cabeçalho fixo (headBottom = 16, só o respiro): o topo pode encostar na borda da janela, nunca passar dela", () => {
    expect(stickyTop({ headBottom: 16, innerHeight: 768, essentialHeight: 700, wholeHeight: 900 })).toBe(16);
    expect(stickyTop({ headBottom: 16, innerHeight: 768, essentialHeight: 740, wholeHeight: 900 })).toBe(12);
    expect(stickyTop({ headBottom: 16, innerHeight: 768, essentialHeight: 752, wholeHeight: 900 })).toBe(0);
    expect(stickyTop({ headBottom: 16, innerHeight: 768, essentialHeight: 753, wholeHeight: 900 })).toBeNull();
  });

  it("teclado em item abaixo da tela (r218 M-2) com o essencial cabendo: cola pelo fim da caixa inteira; sem caber, não gruda (o navegador rola até o item)", () => {
    expect(stickyTop({ ...base, innerHeight: 900, essentialHeight: 600, wholeHeight: 1000, focusLow: true })).toBe(-116);   // 900 - 1000 - 16
    expect(stickyTop({ ...base, innerHeight: 900, essentialHeight: 600, wholeHeight: 500, focusLow: true })).toBe(112);      // a caixa inteira cabe: mesmo top
    expect(stickyTop({ ...base, essentialHeight: 835, wholeHeight: 1200, focusLow: true })).toBeNull();
  });

  it("o limite de 2 linhas no título (~33 px a menos que 3 linhas) pode ser o que faz o essencial caber; quando ainda não cabe, não gruda", () => {
    const linha = Math.round(1.7 * 16 * 1.2);            // lg: 1.7rem, leading 1.2
    const tres = 688;                                    // 1366×768: cabem até 656 px → com 3 linhas não cabe
    expect(stickyTop({ ...base, essentialHeight: tres })).toBeNull();
    expect(stickyTop({ ...base, essentialHeight: tres - linha })).toBe(97);                  // 655 → cabe (a caixa desce 1 px abaixo do cabeçalho)
    expect(stickyTop({ ...base, essentialHeight: tres - linha + 10 })).toBeNull();
  });
});

describe("opção B — versão compacta (decisão do dono, 07/12/2026)", () => {
  const apertado = { ...base, essentialHeight: 835 };
  it("não cabe → modo 'compacta' (caixa inteira solta + compacta); cabe → 'inteira' grudada; celular → nada (null)", () => {
    expect(boxMode(apertado, true)).toEqual({ mode: "compacta" });
    expect(boxMode({ ...base, innerHeight: 1080, essentialHeight: 700 }, true)).toEqual({ mode: "inteira", top: 112 });
    expect(boxMode(apertado, false)).toBeNull();
    expect(boxMode({ ...base, innerHeight: 1080, essentialHeight: 700 }, false)).toBeNull();
  });
  it("em 1920×1080 (a caixa inteira cabe) nada muda: a compacta nunca aparece", () => {
    const m = boxMode({ headBottom: 121, innerHeight: 1080, essentialHeight: 740, wholeHeight: 1100 }, true);
    expect(m).toEqual({ mode: "inteira", top: 121 });
    for (const buttonsBottom of [-500, 0, 50, 121, 400, 900]) expect(compactShown(false, buttonsBottom, 105)).toBe(false);
  });
  it("a compacta aparece ASSIM QUE os botões da caixa inteira saem por cima (sob o cabeçalho) — a parte de baixo da caixa pode seguir na tela", () => {
    expect(compactShown(true, 900, 105)).toBe(false);      // botões ainda na tela (ou abaixo da dobra: ainda não foram vistos)
    expect(compactShown(true, 400, 105)).toBe(false);
    expect(compactShown(true, 105, 105)).toBe(false);      // o botão está inteiro logo abaixo do cabeçalho: ainda é a caixa inteira
    expect(compactShown(true, 104, 105)).toBe(true);       // 1 px do botão passou para baixo do cabeçalho: a compacta assume
    expect(compactShown(true, -300, 105)).toBe(true);
    expect(compactShown(true, Infinity, 105)).toBe(false); // sem botões (compra indisponível): nunca
  });
  it("em qualquer posição dos botões, exatamente um par: o da caixa inteira (algum pixel visível) ou a compacta — nunca os dois, nunca nenhum depois dos botões chegarem à tela", () => {
    const header = 105, viewport = 768, altura = 44;
    for (let buttonsTop = -600; buttonsTop <= 1400; buttonsTop += 3) {
      const inteira = buttonsTop >= header && buttonsTop + altura <= viewport;           // botões inteiros na área visível (abaixo do cabeçalho)
      const compacta = compactShown(true, buttonsTop, header);
      expect(inteira && compacta, `${buttonsTop}`).toBe(false);
      if (buttonsTop + altura <= viewport) expect(inteira || compacta, `${buttonsTop}`).toBe(true);   // já chegaram à tela: um dos dois, sempre
    }
  });
  it("varredura: para toda tela, a compacta e a caixa inteira grudada são exclusivas", () => {
    for (const innerHeight of [600, 720, 768, 800, 900, 1080])
      for (let essentialHeight = 300; essentialHeight <= 1100; essentialHeight += 11) {
        const m = boxMode({ headBottom: 112, innerHeight, essentialHeight, wholeHeight: essentialHeight + 300 }, true)!;
        expect(m.mode === "compacta").toBe(stickyTop({ headBottom: 112, innerHeight, essentialHeight, wholeHeight: 0 }) === null);
        // a compacta só pode aparecer no modo "compacta"; no modo "inteira" (caixa grudada) nunca, onde quer que estejam os botões
        for (const buttonsTop of [-500, 0, 104, 300]) expect(compactShown(m.mode === "compacta", buttonsTop, 105)).toBe(m.mode === "compacta" && buttonsTop < 105);
      }
  });
});

describe("StickyBox e o título — travas de código", () => {
  const box = read("src/components/store/product/sticky-box.tsx");
  const view = read("src/components/store/product/product-view.tsx");
  it("o componente usa o cálculo puro e não tem mais a fórmula antiga com top negativo", () => {
    expect(box).toContain('from "./sticky-box-math"');
    expect(box).not.toMatch(/Math\.min\(headBottom\(\), window\.innerHeight - essentialHeight\(\) - 16\)/);
    expect(box).not.toMatch(/Math\.min\(headBottom\(\), window\.innerHeight - el\.offsetHeight - 16\)/);
  });
  it("sem espaço, a caixa não gruda: position static inline (nada de top negativo); sem JS segue o md:top-28", () => {
    expect(box).toContain('top === null ? { position: "static" as const, ...(tight ? { marginTop: -reserve } : {}) }');
    expect(box).toMatch(/top === undefined \? undefined/);
    expect(box).toContain("md:sticky md:top-28");
    expect(box).not.toMatch(/overflow-y|overflow:/);                                  // nada rola por dentro da caixa
  });
  it("a compacta usa o slot/contexto do StickyBox e é desenhada pelo PurchasePanel (mesmo estado), só com a caixa inteira fora da tela", () => {
    const panel = read("src/components/store/product/purchase-panel.tsx");
    expect(box).toContain("CompactSlotContext.Provider");
    expect(box).toContain('{tight && <div ref={setSlot} data-testid="caixa-compacta-slot" className="pointer-events-none sticky z-30 hidden md:block"');
    expect(box).toContain("marginTop: -reserve");                                            // o slot vai por cima do começo da caixa, sem ocupar lugar (só quando existe a compacta)
    expect(box).toContain("...(tight ? { marginTop: -reserve } : {})");
    expect(box).toContain("height: reserve");                                                // altura REAL da compacta (cresce com "Adicionado"/erro), não um número fixo
    expect(box).toContain('[data-testid="comprar-agora"], [data-testid="adicionar-carrinho"]');   // a compacta nasce quando ESTES botões saem da tela
    expect(box).toContain('matchMedia("(min-width: 48rem)")');                              // MESMO critério do `md:` do Tailwind v4 (r245 M-1): fonte grande não pode separar JS e CSS
    expect(box).not.toContain("768px");
    expect(panel).toMatch(/canBuy && compactSlot && compactShown && createPortal\(/);
    expect(panel).toContain("useContext(CompactSlotContext)");
  });
  it("a compacta não repete id, data-testid nem rótulo da caixa inteira; os botões enviam o MESMO formulário (preço/quantidade/servidor de sempre)", () => {
    const bar = read("src/components/store/product/compact-buy-bar.tsx");
    expect(bar).not.toMatch(/\sid=/);
    expect(bar).toContain("pointer-events-auto");                                           // o slot não pega clique; só a compacta
    expect(bar).not.toContain('data-testid="comprar-agora"');
    expect(bar).not.toContain('data-testid="adicionar-carrinho"');
    expect(bar).toContain('data-testid="comprar-agora-compacta"');
    expect(bar).toContain('data-testid="adicionar-carrinho-compacta"');
    expect(bar.match(/<button type="submit" form="form-carrinho"/g)?.length).toBe(2);
    expect(bar).toContain("formAction={buyAction}");
    expect(bar).toMatch(/aria-label="Resumo da compra"/);
    expect(bar).toContain('className="truncate text-sm font-semibold" title={name}');          // nome em 1 linha com reticências
    expect(bar).toContain("Alterar");
    expect(bar).not.toMatch(/animate-(?!spin)|transition-|duration-/);                        // sem movimento próprio (prefers-reduced-motion); só o giro de "Indo…"
  });
  it("sem foco preso: se a compacta some com o foco dentro, o foco volta ao botão da caixa inteira", () => {
    expect(box).toContain("slot.contains(active)");
    expect(box).toContain('adicionar-carrinho-compacta" ? "adicionar-carrinho" : "comprar-agora"');   // foco volta ao botão correspondente (r245 B-2)
  });
  it("teclado e leitor de tela (r245): foco atrás do cabeçalho/compacta é rolado; só a caixa inteira anuncia; sem leitura de layout na rolagem do celular/1920", () => {
    const bar = read("src/components/store/product/compact-buy-bar.tsx");
    expect(box).toContain('if (!target.matches(":focus-visible")) return;');                // só foco de TECLADO rola a página; o foco do clique do mouse não (r245-b M-1: o clique de compra se perdia)
    expect(box).toContain("if (r.top < limit) window.scrollBy(0,");                          // sem a condição `bottom > header` (M-2)
    expect(box).toContain("headBottom() + (shownNow ? reserveRef.current : 0)");            // limite = cabeçalho + altura real da compacta (M-3)
    expect(bar).not.toContain("aria-live");
    expect(bar).not.toContain('role="alert"');
    expect(bar).toContain("onHeight");
    expect(box).toContain("if (tightNow || shownNow)");                                      // rolagem sem trabalho fora do modo compacta (B-3)
    expect(box).toContain("tightNow = m?.mode === \"compacta\" && buttons().length > 0");     // sem botões de compra não há modo compacta (B-4)
  });
  it("o título dentro da caixa tem no máximo 2 linhas a partir do tablet (md) e leva o nome inteiro no atributo title; o celular não muda", () => {
    const h1 = view.split("\n").find((l) => l.includes('id="produto-nome"')) ?? "";
    expect(h1).toContain("md:line-clamp-2");
    expect(h1).not.toMatch(/(^|[ "])line-clamp-2/);                                     // sem o prefixo md: valeria no celular
    expect(h1).toContain("title={p.name}");
  });
});
