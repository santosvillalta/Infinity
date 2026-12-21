/**
 * Lote L1 (docs/03-funcionalidades/UIUX_L1_BOTOES_FLUTUANTES.md): no celular, nada fixo cobre a tela — o botão do WhatsApp, a faixa
 * de estatística e a barra de compra empilham sem se sobrepor. Lê o código (como os testes de tela): componente, CSS e layout; o
 * contraste do verde é CALCULADO contra os fundos da loja nos dois temas. A posição real é conferida no E2E `lgpd-estatistica`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const css = read("src/app/globals.css");
const fab = read("src/components/store/whatsapp-fab.tsx");
const faixa = read("src/components/store/stats-notice.tsx");
const layout = read("src/app/(storefront)/layout.tsx");

const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** `--st-bg` do bloco `.store` (claro) e do bloco escuro. */
const fundos = () => {
  const claro = css.match(/\.store \{\n\s+--st-bg: (#[0-9a-fA-F]{6})/); const escuro = css.match(/\.store \{\n\s+--st-bg: (#[0-9a-fA-F]{6});\n\s+--st-surface: #16171b/);
  expect(claro, "fundo claro da loja").not.toBeNull(); expect(escuro, "fundo escuro da loja").not.toBeNull();
  return [claro![1], escuro![1]];
};

describe("botão do WhatsApp", () => {
  it("é redondo, só com o logo do WhatsApp, e mantém o nome acessível 'Falar no WhatsApp' (leitor de tela e toque de 56 px)", () => {
    expect(fab).toMatch(/aria-label="Falar no WhatsApp"/);
    expect(fab).toMatch(/<WhatsAppIcon className="h-7 w-7"/);                         // logo do WhatsApp (07/12/2026; antes: balão genérico)
    expect(fab).not.toMatch(/MessageCircle/);
    expect(fab).toMatch(/\bh-14 w-14\b/);
    expect(fab).toMatch(/\brounded-full\b/);
    expect(fab).not.toMatch(/>WhatsApp<\/a>/);                                       // o texto solto saiu
  });
  it("o verde novo tem contraste: ícone branco ≥ 4,5:1 e o botão ≥ 3:1 contra o fundo da loja nos dois temas", () => {
    const m = fab.match(/bg-\[(#[0-9a-fA-F]{6})\]/); expect(m, "cor do botão como hex").not.toBeNull();
    const verde = m![1];
    expect(fab).not.toMatch(/bg-green-600/);
    expect(contraste("#ffffff", verde)).toBeGreaterThanOrEqual(4.5);
    for (const f of fundos()) expect(contraste(verde, f)).toBeGreaterThanOrEqual(3);
  });
});

describe("faixa de estatística no celular", () => {
  it("vira faixa colada no rodapé (largura toda); no computador continua o cartão do canto esquerdo", () => {
    expect(faixa).toMatch(/\binset-x-0 bottom-0\b/);
    expect(faixa).toMatch(/sm:inset-x-auto sm:bottom-4 sm:left-4 sm:max-w-md/);
  });
  it("informa a própria altura (--st-stats-h) para o WhatsApp e o rodapé ficarem acima dela, e limpa ao sumir", () => {
    expect(faixa).toMatch(/ResizeObserver/);
    expect(faixa).toMatch(/setProperty\("--st-stats-h"/);
    expect(faixa).toMatch(/removeProperty\("--st-stats-h"\)/);
  });
  it("o texto da LGPD não muda (R-08 §12)", () => {
    expect(faixa).toContain("Usamos estatísticas simples da navegação, <strong className=\"font-semibold\">sem o seu nome</strong>, para melhorar a loja. Você pode recusar.");
  });
});

describe("empilhamento no celular (globals.css)", () => {
  it("com a faixa aberta, o WhatsApp sobe acima dela (usa a altura informada)", () => {
    expect(css).toMatch(/\.store:has\(\.st-stats\) \.st-wa \{ bottom: calc\(var\(--st-stats-h, [0-9.]+rem\) \+ [0-9.]+rem\)/);
  });
  it("com a barra de compra: a faixa fica logo acima da barra e o WhatsApp acima das duas", () => {
    expect(css).toMatch(/\.store:has\(\.st-buybar\) \.st-stats \{ bottom: calc\(var\(--st-buybar-h, 5\.75rem\) \+ env\(safe-area-inset-bottom\)\)/);
    expect(css).toMatch(/\.store:has\(\.st-buybar\):has\(\.st-stats\) \.st-wa \{ bottom: calc\(var\(--st-buybar-h, 5\.75rem\) \+ var\(--st-stats-h, [0-9.]+rem\) \+ [0-9.]+rem\)/);
  });
  it("a faixa some enquanto o menu do celular está aberto (não cobre as categorias)", () => {
    expect(css).toMatch(/\.store:has\(#menu-loja\) \.st-stats \{ display: none; \}/);
    expect(read("src/components/store/site-header.tsx")).toMatch(/id="menu-loja"/);
  });
  it("o rodapé ganha espaço embaixo, SÓ NO CELULAR, para os últimos links não ficarem atrás do WhatsApp nem da faixa", () => {
    expect(layout).toMatch(/<footer className="mt-16[^"]*\bst-footer"/);              // classe no FIM: stats-notice.test.ts procura `<footer className="mt-16`
    // o espaço vai no conteúdo do rodapé (1º filho), antes da linha RGB do fim; revisão do #119 (MÉDIA): dentro do bloco do celular
    // 06/12/2026: a faixa de compra em quantidade virou o 1º filho do rodapé; o espaço passa para o bloco principal (`.st-footer-main`)
    expect(css).toMatch(/@media \(max-width: 639\.98px\) \{\n  \.store:has\(\.st-wa\) \.st-footer > \.st-footer-main \{ padding-bottom: [0-9.]+rem; \}\n  \.store:has\(\.st-stats\) \.st-footer > \.st-footer-main \{ padding-bottom: calc\(var\(--st-stats-h, [0-9.]+rem\) \+ [0-9.]+rem\); \}\n\}/);
    expect(css.match(/\.st-footer > \.st-footer-main/g)).toHaveLength(2);            // nenhuma cópia fora do bloco do celular
    expect(layout).toMatch(/className="st-footer-main /);
  });
});

describe("revisão do #119 (baixas)", () => {
  it("a faixa no celular tem texto de pelo menos 14 px (text-sm)", () => {
    expect(faixa).toMatch(/bottom-0 [^"]*\btext-sm\b/);
    expect(faixa).not.toMatch(/text-\[0\.8125rem\]/);
  });
});
