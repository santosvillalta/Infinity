/**
 * Lote L6 (docs/03-funcionalidades/UIUX_L6_CONTA_NO_CELULAR.md): conta do cliente no celular. Lê o código (como os testes de tela).
 * Só aparência: textos, passos e ids dos formulários não mudam.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("abas da conta no celular", () => {
  const nav = read("src/components/store/account/account-nav.tsx");
  it("a fileira rola sozinha até a aba ativa, só na horizontal (sem scrollIntoView, que faria a página pular)", () => {
    expect(nav).toMatch(/scrollTo\(\{ left:/);
    expect(nav).not.toMatch(/scrollIntoView/);
    expect(nav).toMatch(/aria-current=\{on \? "page" : undefined\}/);
  });
  it("as bordas da fileira mostram que dá para rolar (degradê) e no computador continua a coluna", () => {
    expect(nav).toMatch(/mask-image/);
    expect(nav).toMatch(/lg:\[mask-image:none\]/);
  });
  it("revisão do #125: a fileira é 'relative' — o offsetLeft da aba é medido a partir dela (e não de outro ancestral)", () => {
    expect(nav).toMatch(/<nav ref=\{faixa\}[^>]*className="relative /);
  });
});

describe("revisão do #125: botão desativado não reage ao mouse", () => {
  const css = read("src/app/globals.css");
  it("não sobe e não acende a linha RGB quando está desativado", () => {
    expect(css).toMatch(/\.store \.st-btn:not\(:disabled\):hover \{ transform: translateY\(-1px\)/);
    expect(css).toMatch(/\.store \.st-btn-primary:not\(:disabled\):hover::after \{ transform: scaleX\(1\); \}/);
    expect(css).not.toMatch(/\.store \.st-btn:hover \{ transform/);
  });
});

describe("botões de envio da conta", () => {
  const forms = read("src/components/store/account/auth-forms.tsx");
  const priv = read("src/components/store/account/privacy-forms.tsx");
  it("desativado tem cara de desativado (fundo suave, texto apagado, cursor de proibido)", () => {
    expect(forms).toMatch(/disabled:bg-st-soft/);
    expect(forms).toMatch(/disabled:text-st-muted/);
    expect(forms).toMatch(/disabled:cursor-not-allowed/);
  });
  it("SubmitButton tem a opção 'danger', usada nos dois botões de excluir a conta (textos iguais)", () => {
    expect(forms).toMatch(/danger\?: boolean/);
    // (o ícone dentro do botão tem ">": a linha do botão inteira é conferida)
    expect(priv).toMatch(/<SubmitButton danger [^\n]*>Quero excluir minha conta<\/SubmitButton>/);
    expect(priv).toMatch(/<SubmitButton danger [^\n]*>Excluir minha conta em 7 dias<\/SubmitButton>/);
    expect(priv).toContain('id="excluir-conta"');
  });
});
