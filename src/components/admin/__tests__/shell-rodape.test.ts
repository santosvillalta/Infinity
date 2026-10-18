/**
 * Rodapé da barra lateral do painel com o menu RECOLHIDO (docs/03-funcionalidades/UIUX_MENU_E_LINKS.md §9). Na coluna de 64 px o rodapé de texto
 * ("Segurança" + "Sair") não cabia e saía cortado dos dois lados; agora o recolhido tem dois botões-ícone de 40 px com nome acessível e rótulo
 * visível no foco e no hover. Renderiza o componente de verdade (react-dom/server) e lê a casca e o layout (como os outros testes de tela).
 */
import { readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
(globalThis as unknown as { React: typeof React }).React = React;
const { createElement } = React;

const ler = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const shell = ler("src/components/admin/shell.tsx");
const layout = ler("src/app/(admin)/admin/layout.tsx");
const css = ler("src/app/globals.css");

type Mod = typeof import("../account-actions");
let AccountActions: Mod["AccountActions"];
const sair = async () => { /* a ação do servidor (aqui só um stand-in: a renderização não a chama) */ };
const html = (compact: boolean) => renderToStaticMarkup(createElement(AccountActions, { signOutAction: sair, compact }));
const tag = (h: string, re: RegExp) => { const m = h.match(re); expect(m, `não achei ${re}`).not.toBeNull(); return m![0]; };

describe("rodapé do menu recolhido — dois ícones com nome acessível e rótulo no foco", () => {
  beforeAll(async () => { ({ AccountActions } = await import("../account-actions")); });
  it("cada item é um alvo de 40 × 40 px com aria-label; o ícone e o rótulo visual são aria-hidden (sem leitura dupla)", () => {
    const h = html(true);
    const link = tag(h, /<a\b[^>]*href="\/admin\/seguranca"[^>]*>/);
    expect(link).toMatch(/aria-label="Segurança"/);
    expect(link).toMatch(/\bh-10\b/); expect(link).toMatch(/\bw-10\b/);
    const botao = tag(h, /<button\b[^>]*type="submit"[^>]*>/);
    expect(botao).toMatch(/aria-label="Sair"/);
    expect(botao).toMatch(/\bh-10\b/); expect(botao).toMatch(/\bw-10\b/);
    expect(h.match(/<svg\b[^>]*aria-hidden="true"/g) ?? []).toHaveLength(2);                 // os dois ícones
    expect(h.match(/<span\b[^>]*aria-hidden="true"[^>]*>(Segurança|Sair)<\/span>/g) ?? []).toHaveLength(2);   // os dois rótulos
  });
  it("o rótulo aparece no FOCO por teclado e no hover (nada essencial só no hover); o toque não depende dele (o nome vem do aria-label)", () => {
    const rotulos = html(true).match(/<span\b[^>]*aria-hidden="true"[^>]*>(?:Segurança|Sair)<\/span>/g) ?? [];
    expect(rotulos).toHaveLength(2);
    for (const r of rotulos) {
      expect(r).toMatch(/group-focus-visible:block/); expect(r).toMatch(/group-hover:block/);
      expect(r).toMatch(/class="[^"]*(?:^|\s|")hidden(?:\s|")/); expect(r).toMatch(/\bz-50\b/); expect(r).toMatch(/left-full/);   // fechado por padrão, por cima do conteúdo, ao lado da coluna
    }
    expect(html(true).match(/\bgroup\b(?!-)/g)?.length).toBeGreaterThanOrEqual(2);              // `group` em cada alvo, para os dois estados do rótulo
  });
  it("o recolhido NÃO repete o texto cortado: nada de 'ui-link' nem do ícone de saída solto ao lado do texto", () => {
    const h = html(true);
    expect(h).not.toMatch(/ui-link/);
    expect(h.match(/<svg\b/g) ?? []).toHaveLength(2);
  });
  it("expandido: igual ao do #85 — 'Segurança' (link) e 'Sair' (botão do formulário de saída), ambos ui-link", () => {
    const h = html(false);
    expect(h).toMatch(/<a\b[^>]*href="\/admin\/seguranca"[^>]*class="ui-link"[^>]*>Segurança<\/a>|<a\b[^>]*class="ui-link"[^>]*href="\/admin\/seguranca"[^>]*>Segurança<\/a>/);
    expect(h).toMatch(/<button\b[^>]*type="submit"[^>]*class="ui-link"[^>]*>Sair<\/button>|<button\b[^>]*class="ui-link"[^>]*type="submit"[^>]*>Sair<\/button>/);
    expect(h).not.toMatch(/aria-label=/);
    expect(h).not.toMatch(/\bh-10\b/);
  });
  it("o formulário de saída é um só em cada modo (a ação do servidor mora num lugar só)", () => {
    for (const compact of [false, true]) expect(html(compact).match(/<form\b/g) ?? []).toHaveLength(1);
  });
  it("o contraste dos ícones (text-ad-ink-2) sobre o fundo da barra (--ad-subtle) é ≥ 4,5:1, claro e escuro (WCAG 1.4.11 pede 3:1; sobra margem)", () => {
    expect(html(true)).toMatch(/text-ad-ink-2/);
    const bloco = (abre: string, de = 0) => { const i = css.indexOf(abre, de); expect(i, abre).toBeGreaterThanOrEqual(0); let d = 0; let k = css.indexOf("{", i); const ini = k; for (; k < css.length; k++) { if (css[k] === "{") d++; else if (css[k] === "}" && --d === 0) break; } return css.slice(ini + 1, k); };
    const tok = (b: string, n: string) => { const m = b.match(new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`)); expect(m, n).not.toBeNull(); return m![1]; };
    const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const claro = bloco("\n.adm {"); const escuro = bloco("  .adm {", css.indexOf("@media (prefers-color-scheme: dark) {\n  .adm {"));
    for (const b of [claro, escuro]) expect(ratio(tok(b, "--ad-ink-2"), tok(b, "--ad-subtle"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("casca e layout — quem mostra o quê", () => {
  it("a casca recebe `signOutCompact` e o usa só no recolhido; o expandido e a gaveta continuam com `signOut`", () => {
    expect(shell).toMatch(/signOutCompact\?: React\.ReactNode/);
    expect(shell).toMatch(/compact && signOutCompact/);
    expect(shell).toMatch(/\{rodape\(collapsed\)\}/);                                    // a lateral (recolhe)
    expect(shell).toMatch(/\{rodape\(false\)\}/);                                        // a gaveta (nunca recolhida)
    expect(shell).toMatch(/\{signOut\}/);
  });
  it("a coluna recolhida fica por cima do conteúdo (o rótulo do foco abre para fora dela)", () => {
    expect(shell).toMatch(/collapsed \? "[^"]*\bz-20\b[^"]*" : "w-64"/);
  });
  it("o layout monta os dois nós do MESMO componente e da mesma ação; o formulário de saída não mora mais nele", () => {
    expect(layout).toMatch(/import \{ AccountActions \} from "@\/components\/admin\/account-actions"/);
    expect((layout.match(/<AccountActions\b[^>]*signOutAction=\{signOutAction\}/g) ?? []).length).toBe(2);
    expect(layout).toMatch(/<AccountActions\b[^>]*\bcompact\b[^>]*signOutAction=\{signOutAction\}|<AccountActions\b[^>]*signOutAction=\{signOutAction\}[^>]*\bcompact\b/);
    expect(layout).toMatch(/signOutCompact=\{sairCompacto\}/);
    expect(layout).not.toMatch(/<form action=\{signOutAction\}/);
  });
});
