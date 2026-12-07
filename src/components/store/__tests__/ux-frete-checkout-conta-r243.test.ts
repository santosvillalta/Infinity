/**
 * Ajustes da revisão r243 (coordenacao/revisoes/r243-ux-frete-checkout-conta.md) sobre o #243. Só tela.
 *  M1: o e2e de largura da conta precisa REPRODUZIR o caso do iPhone (conta com "Último pedido" truncado) — antes entrava como Ana, sem pedidos.
 *  B3: a rolagem até as opções do checkout espera o "Calculando…" sumir e alinha pelo topo.
 *  B5: alvos de foco da rolagem mostram o indicador de foco do navegador (sem outline-none) e o grupo vazio do produto não entra na árvore de acessibilidade.
 *  B6 + registro: o doc não promete mais do que o teste pega; B1, B2, B4 e B7 ficam registrados.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const flow = read("src/components/store/checkout/checkout-flow.tsx");
const panel = read("src/components/store/product/purchase-panel.tsx");
const spec = read("tests/e2e/ux-frete-checkout-conta.spec.ts");
const doc = read("docs/03-funcionalidades/UX_FRETE_CHECKOUT_CONTA.md");
const lineWith = (src: string, needle: string) => src.split("\n").find((l) => l.includes(needle)) ?? "";

describe("M1: o e2e da largura da conta reproduz o 'Último pedido' truncado", () => {
  const bloco = spec.slice(spec.indexOf("Arq 45 — sem rolagem lateral"));
  it("entra com a conta DORA (último pedido já entregue); Ana não tem pedido e Bruno/Elisa têm pedido em andamento, que esconde o 'Último pedido'", () => {
    expect(bloco).toContain("dora.teste@exemplo.com");
    expect(bloco).not.toContain("ana.teste@exemplo.com");
    expect(read("scripts/e2e/accounts.ts")).toMatch(/"dora\.teste@exemplo\.com": "[^"]+"/);
    const prep = read("scripts/e2e/prepare-accounts.ts");
    expect(prep).toContain("dora.teste@exemplo.com");
    expect(prep).toMatch(/setState\(d1, "delivered"/);                                  // o último pedido dela NÃO está em andamento
  });
  it("exige que exista um .truncate no main ANTES de injetar o nome longo (sem isso o teste passaria verde mesmo sem a correção)", () => {
    expect(bloco).toMatch(/locator\("main \.truncate"\)\)\.not\.toHaveCount\(0\)/);
    expect(bloco.indexOf('main .truncate"')).toBeLessThan(bloco.indexOf("Extra Longo"));
  });
  it("usa a checagem forte do conta.spec: sem rolagem lateral E nenhum elemento do main passa da borda", () => {
    expect(spec).toMatch(/scrollWidth <= vw/);
    expect(spec).toMatch(/r\.right <= vw \+ 1/);
    expect(spec).toMatch(/overflowX/);                                                   // faixa com rolagem própria (abas) é intencional
    expect(bloco).toMatch(/await noOverflow\(page\);/);                                  // e a checagem forte é a USADA nas telas da conta
  });
  it("não afirma mais que /minha-conta/pedidos tem nome 'sem quebra' (o card de pedido quebra linha)", () => {
    expect(spec).not.toMatch(/\/minha-conta\/pedidos \(nome de produto sem quebra\)/);
  });
});

describe("B3: opções do checkout — rola depois do cálculo, alinhando pelo topo", () => {
  it("a revelação 'options' espera o 'Calculando…' acabar (quoting) e só roda uma vez por pedido de rolagem", () => {
    expect(flow).toMatch(/revealReq\.kind === "options" && quoting\) return/);
    expect(flow).toMatch(/\[revealReq, quoting\]/);
    expect(flow).toMatch(/doneReveal\.current/);
  });
  it("alinha as opções pelo topo (block start), com a margem do cabeçalho; os erros de campo continuam centralizados", () => {
    expect(flow).toMatch(/revealElement\(optionsRef\.current, \{ block: "start" \}\)/);
    expect(flow).toMatch(/revealFirstError\(rootRef\.current\)/);
  });
});

describe("B5: foco visível nos alvos da rolagem", () => {
  it("fieldset 'Forma de entrega', aviso do frete, banner de erro, título da etapa e área de opções do produto SEM outline-none", () => {
    for (const [src, needle] of [[flow, "ref={optionsRef}"], [flow, "data-form-error"], [flow, "ref={bannerRef}"], [flow, "ref={refEl}"], [panel, "ref={resultRef}"]] as const)
      expect(lineWith(src, needle), needle).not.toMatch(/outline-none/);
  });
  it("campos continuam como estavam (têm borda de foco própria: focus:border-st-ink)", () => {
    expect(flow).toMatch(/outline-none transition-colors placeholder:text-st-muted focus:border-st-ink/);
  });
  it("produto: a região 'Opções de frete' só vira grupo nomeado/viva quando há conteúdo (vazia, não fica na árvore de acessibilidade)", () => {
    const l = lineWith(panel, "ref={resultRef}");
    expect(l).toMatch(/role=\{hasShipping \? "group" : undefined\}/);
    expect(l).toMatch(/aria-label=\{hasShipping \? "Opções de frete" : undefined\}/);
    // r243 B9: a região viva existe SEMPRE (vazia); uma região que nasce viva junto com o conteúdo costuma não ser anunciada pelos leitores de tela
    expect(l).toMatch(/aria-live="polite"/);
    expect(l).not.toMatch(/aria-live=\{/);
  });
});

describe("B6 e registro da revisão r243 no doc", () => {
  it("título com a data certa (07/12/2026) e sem a promessa de pegar 'página nova' de qualquer formato", () => {
    expect(doc.split("\n")[0]).toContain("07/12/2026");
    expect(doc).not.toMatch(/página nova no futuro também é pega/);
    expect(doc).toMatch(/formato literal/);
  });
  it("explica por que a conta do e2e é a Dora (Bruno e Elisa têm pedido em andamento mais recente)", () => {
    expect(doc).toMatch(/Dora/);
    expect(doc).toMatch(/Último pedido/);
  });
  it("B8: o pedido da Dora usa o pixel (50.000 un.), não a receptora RCV-DH7508 (8 un.: a folga acabava)", () => {
    const l = lineWith(read("scripts/e2e/prepare-accounts.ts"), "const d1 = await order(");
    expect(l).toContain('sku: "PIX-P39-OUT", packQty: 100, qty: 1');
    expect(l).not.toContain("RCV-DH7508");
    expect(doc).toMatch(/B8/);
    expect(doc).toMatch(/B9/);
  });
  it("registra as ressalvas B1, B2, B4 e B7 como conhecidas (nenhuma muda regra)", () => {
    for (const k of ["B1", "B2", "B4", "B7"]) expect(doc, k).toMatch(new RegExp(`\\b${k}\\b`));
    expect(doc).toContain("r243");
  });
});
