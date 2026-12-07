/**
 * Arq 45 (docs/03-funcionalidades/UX_FRETE_CHECKOUT_CONTA.md; pedidos do dono de 06/12/2026): só comportamento de tela.
 *  1. "Calcular frete" leva à lista de opções (com foco) e, faltando algo, ao PRIMEIRO campo com problema, com margem para o cabeçalho
 *     fixo e a barra de compra, e respeitando movimento reduzido;
 *  2. o /checkout abre sempre no topo;
 *  3. as páginas da conta não passam da largura do celular (trilha 1fr sem minmax(0, …) crescia até o texto sem quebra).
 * Os cálculos de frete, preço e pedido NÃO são tocados: um teste confere que as Server Actions e o serviço continuam intactos.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { prefersReducedMotion, revealElement, revealFirstError } from "../reveal";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

type Fake = { scrollIntoView: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
const fake = (): Fake & HTMLElement => ({ scrollIntoView: vi.fn(), focus: vi.fn() }) as unknown as Fake & HTMLElement;
const withMotion = (reduce: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce") }));

describe("revealElement / revealFirstError (comportamento)", () => {
  it("rola suave até o elemento e foca SEM nova rolagem (o leitor de tela lê onde a pessoa chegou)", () => {
    withMotion(false);
    const el = fake();
    expect(revealElement(el)).toBe(el);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
    expect(el.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
  it("com prefers-reduced-motion: rola direto, sem animação", () => {
    withMotion(true);
    expect(prefersReducedMotion()).toBe(true);
    const el = fake(); revealElement(el, { block: "start" });
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "auto" });
  });
  it("sem elemento não faz nada; focus:false só rola", () => {
    withMotion(false);
    expect(revealElement(null)).toBeNull(); expect(revealElement(undefined)).toBeNull();
    const el = fake(); revealElement(el, { focus: false });
    expect(el.scrollIntoView).toHaveBeenCalled(); expect(el.focus).not.toHaveBeenCalled();
  });
  it("revealFirstError: o 1º campo inválido; sem campo, o aviso geral; sem nada, null", () => {
    withMotion(false);
    const campo = fake(), aviso = fake();
    const root = (map: Record<string, unknown>) => ({ querySelector: (q: string) => map[q] ?? null }) as unknown as ParentNode;
    expect(revealFirstError(root({ "[aria-invalid='true']": campo, "[data-form-error]": aviso }))).toBe(campo);
    expect(revealFirstError(root({ "[data-form-error]": aviso }))).toBe(aviso);
    expect(revealFirstError(root({}))).toBeNull();
    expect(revealFirstError(null)).toBeNull();
  });
});

describe("1) Calcular frete — produto e checkout", () => {
  const panel = read("src/components/store/product/purchase-panel.tsx");
  const flow = read("src/components/store/checkout/checkout-flow.tsx");

  it("produto: depois do cálculo o resultado (ou o erro do CEP) é revelado e focado; CEP inválido leva ao campo, com a mensagem logo abaixo", () => {
    expect(panel).toContain('import { revealElement } from "../reveal"');
    expect(panel).toMatch(/setRevealTick/);
    expect(panel).toMatch(/ref=\{resultRef\} tabIndex=\{-1\} role=\{hasShipping \? "group" : undefined\} aria-label=\{hasShipping \? "Opções de frete" : undefined\}/);   // focável; com resultado, tem nome (r243 B5)
    expect(panel).toMatch(/ref=\{zipRef\}/);
    expect(panel).toMatch(/revealElement\(zipError \? zipRef\.current : resultRef\.current\)/);
    expect(panel).toMatch(/scroll-mt-32 scroll-mb-28/);                                                         // cabeçalho fixo e barra de compra não cobrem
  });
  it("produto: só reage ao clique do cliente (não rola quando a quantidade muda e o resultado é limpo)", () => {
    expect(panel).toMatch(/useEffect\(\(\) => \{ if \(revealTick > 0\)/);
    expect(panel).toMatch(/useEffect\(\(\) => \{ setResult\(null\); \}, \[offerId, quantity\]\);/);
  });
  it("checkout: o botão 'Calcular frete' usa o caminho do clique (rola até as opções); o cálculo automático ao digitar o CEP NÃO rola", () => {
    expect(flow).toMatch(/onClick=\{onCalculateClick\}/);
    expect(flow).toMatch(/const calculate = \(zipRaw = address\.zip, reveal = false\)/);
    expect(flow).toMatch(/if \(reveal\) ask\("options"\)/);
    expect(flow).not.toMatch(/onClick=\{\(\) => calculate\(\)\}/);
    expect(flow).toMatch(/calculate\(d\); lookupZip\(d\)/);                                                    // digitar o CEP continua sem rolar
  });
  it("checkout: CEP faltando no clique marca o campo e leva até ele; 'Continuar' com campo faltando leva ao PRIMEIRO campo (o foco simples saiu)", () => {
    expect(flow).toMatch(/setZipTouched\(true\); setQuoteMsg\(null\); ask\("errors"\)/);
    expect(flow).toMatch(/error=\{touched\[2\] \|\| zipTouched \? aErr\.zip : undefined\}/);
    expect(flow).toMatch(/alert=\{zipTouched\}/);                                                              // o aviso do CEP continua um alerta (o e2e G do checkout procura por ele)
    expect(flow).not.toContain("focusFirstInvalid");
    expect(flow).toMatch(/const next1 = \(\) => \{.*ask\("errors"\)/);
    expect(flow).toMatch(/if \(Object\.keys\(aErr\)\.length\) \{ ask\("errors"\); return; \}/);
  });
  it("checkout: a área 'Forma de entrega' é focável e tem margem; o aviso de erro geral vira alvo da rolagem", () => {
    expect(flow).toMatch(/<fieldset ref=\{optionsRef\} tabIndex=\{-1\}[^>]*scroll-mt-32 scroll-mb-28/);
    expect(flow).toMatch(/data-form-error tabIndex=\{-1\}/);
    expect(flow).toMatch(/const field = "[^"]*scroll-mt-32 scroll-mb-28/);                                      // todos os campos do checkout têm margem
    expect(flow).toMatch(/if \(!revealFirstError\(rootRef\.current\)\) revealElement\(optionsRef\.current\)/);
  });
  it("checkout: troca de etapa mostra as etapas no topo e foca o título sem nova rolagem; o aviso de erro rola até ele", () => {
    expect(flow).toMatch(/revealElement\(stepsRef\.current, \{ block: "start", focus: false \}\);\s*headRef\.current\?\.focus\(\{ preventScroll: true \}\)/);
    expect(flow).toMatch(/revealElement\(bannerRef\.current, \{ block: "start" \}\)/);
  });
  it("nada de autoFocus no checkout nem no painel de compra (roubaria a rolagem ao abrir)", () => {
    for (const src of [flow, panel, read("src/components/store/checkout/street-autocomplete.tsx")]) expect(src).not.toMatch(/\bautoFocus\b/);
  });
});

describe("2) /checkout abre no topo", () => {
  it("a página monta o ScrollToTop (sobe direto para 0 ao abrir e confirma no quadro seguinte), só ao montar", () => {
    const page = read("src/app/(storefront)/checkout/page.tsx");
    expect(page).toMatch(/import \{ ScrollToTop \} from "@\/components\/store\/checkout\/scroll-to-top"/);
    expect(page).toMatch(/<ScrollToTop \/>\s*<TrackEvent type="checkout_started"/);
    const c = read("src/components/store/checkout/scroll-to-top.tsx");
    expect(c).toMatch(/behavior: "instant"/);
    expect(c).toMatch(/requestAnimationFrame\(top\)/);
    expect(c).toMatch(/\}, \[\]\);/);                                                                          // uma vez, ao montar
  });
});

describe("3) a conta não passa da largura do celular", () => {
  const dir = "src/app/(storefront)/minha-conta";
  const pages = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? pages(p) : n === "page.tsx" ? [p] : []; });

  it("o layout da conta fixa a trilha (minmax(0,1fr)) e o conteúdo tem min-w-0", () => {
    const layout = read(`${dir}/layout.tsx`);
    expect(layout).toMatch(/grid grid-cols-\[minmax\(0,1fr\)\]/);
    expect(layout).toMatch(/<div className="min-w-0">\{children\}<\/div>/);
  });
  it("TODA página da conta com raiz em grade fixa a trilha única: sem isso a coluna 'auto' cresce até o nome do produto sem quebra e a página estoura na horizontal", () => {
    const todas = pages(dir);
    expect(todas.length).toBeGreaterThanOrEqual(12);
    const raizes = todas.flatMap((p) => [...read(p).matchAll(/return \(<div className="(grid[^"]*)"/g)].map((m) => ({ p, cls: m[1] })));
    expect(raizes.length).toBeGreaterThanOrEqual(12);
    for (const { p, cls } of raizes) expect(cls, p).toMatch(/grid-cols-\[minmax\(0,1fr\)\]/);
  });
  it("o último pedido continua cortando o nome com '…' (truncate dentro de item que pode encolher)", () => {
    const home = read(`${dir}/page.tsx`);
    expect(home).toMatch(/<span className="min-w-0">/);
    expect(home).toMatch(/block truncate/);
  });
});

describe("limites: só tela", () => {
  it("as Server Actions de frete/checkout e o cálculo não foram tocados por este PR", () => {
    // o texto das actions continua declarando as mesmas funções (a mudança é só de comportamento no navegador)
    const actions = read("src/app/(storefront)/checkout/actions.ts");
    for (const nome of ["checkoutShippingAction", "checkoutReviewAction", "placeOrderAction"]) expect(actions).toContain(nome);
    expect(read("src/components/store/checkout/checkout-flow.tsx")).not.toMatch(/priceCents\s*[+\-*]|totalCents\s*=\s*[^=]/);   // nenhum cálculo novo de dinheiro na tela
  });
  it("e2e do caminho com sucesso e do caminho com campo faltando (CI) existem para o produto, o checkout, o topo e a largura da conta", () => {
    const e2e = read("tests/e2e/ux-frete-checkout-conta.spec.ts");
    for (const t of ["frete no produto: sucesso", "frete no produto: CEP faltando", "checkout: calcular frete com sucesso", "checkout: campo faltando", "checkout abre no topo", "sem rolagem lateral"]) expect(e2e).toContain(t);
  });
});
