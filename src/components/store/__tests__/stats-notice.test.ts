/**
 * LGPD parte 1 (R-08 §12): a faixa discreta de estatística, o canal "Privacidade" e o cookie de escolha. Lê o código (como os testes
 * de tela do painel): nada essencial só no hover, nada que bloqueie, toque de 44 px, e a faixa fora do checkout.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("faixa de estatística (StatsNotice)", () => {
  const src = read("src/components/store/stats-notice.tsx");
  it("é uma região comum: não é diálogo, não prende o foco, não depende de hover", () => {
    expect(src).toMatch(/role="region"/);
    expect(src).not.toMatch(/role="dialog"|aria-modal|autoFocus|onMouse|group-hover|hover:(?!underline|bg|text|border)/);
  });
  it("tem 'Recusar estatística' e 'Entendi' como botões de formulário (funcionam sem JavaScript), com altura de toque de 44 px, e o link da política", () => {
    expect(src).toMatch(/Recusar estatística/);
    expect(src).toMatch(/Entendi/);
    expect(src).toMatch(/action=\{setStatsChoiceAction\}/);
    expect(src).toMatch(/name="choice" value="off"/);
    expect(src).toMatch(/name="choice" value="seen"/);
    expect((src.match(/min-h-11/g) ?? []).length).toBeGreaterThanOrEqual(2);          // os dois botões (o link está dentro da frase: exceção de alvo do WCAG 2.5.8)
    expect(src).toMatch(/\/institucional\/privacidade/);
  });
  it("não cobre o botão de WhatsApp no celular e não ocupa a tela toda (lote L1: faixa colada no rodapé; o WhatsApp sobe acima dela — botoes-flutuantes.test.ts)", () => {
    expect(src).toMatch(/inset-x-0 bottom-0/);
    expect(src).toMatch(/sm:bottom-4/);
    expect(src).toMatch(/sm:max-w-md/);
  });
});

describe("layout da loja", () => {
  const layout = read("src/app/(storefront)/layout.tsx");
  it("mostra a faixa só sem escolha e sem Sec-GPC/DNT, e fora do checkout (no ramo que não é o 'foco')", () => {
    expect(layout).toMatch(/parseStatsChoice/);
    expect(layout).toContain("(await cookies()).get(STATS_COOKIE)");
    expect(layout).toMatch(/optedOutByBrowser/);
    const a = layout.indexOf("<StatsNotice"); const rodape = layout.indexOf('<footer className="mt-16'); const fim = layout.indexOf("</FocusAware>");
    expect(a).toBeGreaterThan(rodape);
    expect(a).toBeLessThan(fim);
  });
});

describe("página de privacidade", () => {
  const page = read("src/app/(storefront)/institucional/[slug]/page.tsx");
  it("mostra o canal (e-mail de Empresa com o assunto 'Privacidade') e o painel da escolha de estatística, só na página de privacidade", () => {
    expect(page).toMatch(/slug === "privacidade"/);
    expect(page).toMatch(/subject=Privacidade/);
    expect(page).toMatch(/contact\.email/);
    expect(page).toMatch(/StatsChoicePanel/);
  });
});

describe("testes de ponta a ponta", () => {
  it("abrem a loja com o cookie 'seen' (a faixa não cobre botão nenhum); o teste da faixa usa navegador limpo", () => {
    expect(read("playwright.config.ts")).toMatch(/infinity_stats/);
    expect(read("tests/e2e/lgpd-estatistica.spec.ts")).toMatch(/storageState: \{ cookies: \[\], origins: \[\] \}/);
  });
});
