/**
 * Rodapé da barra lateral do painel com o menu RECOLHIDO (docs/03-funcionalidades/UIUX_MENU_E_LINKS.md §9). Na coluna de 64 px o rodapé de texto
 * ("Segurança" + "Sair") não cabia e saía cortado dos dois lados; agora o recolhido tem dois botões-ícone de 40 px com nome acessível e um rótulo
 * visual no foco por teclado e no hover que cumpre a WCAG 1.4.13 (dá para dispensar com Esc, para sobrevoar e fica enquanto o foco/mouse ficam).
 * Renderiza o componente de verdade (react-dom/server), testa o estado do rótulo como função pura e lê a casca e o layout (como os outros testes de tela).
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
type Rot = typeof import("../account-actions-compact");
let AccountActions: Mod["AccountActions"];
let rot: Rot;
const sair = async () => { /* a ação do servidor (aqui só um stand-in: a renderização não a chama) */ };
const html = (compact: boolean) => renderToStaticMarkup(createElement(AccountActions, { signOutAction: sair, compact }));
const tag = (h: string, re: RegExp) => { const m = h.match(re); expect(m, `não achei ${re}`).not.toBeNull(); return m![0]; };

describe("rodapé do menu recolhido — dois ícones com nome acessível", () => {
  beforeAll(async () => { ({ AccountActions } = await import("../account-actions")); rot = await import("../account-actions-compact"); });

  it("cada item é um alvo de 40 × 40 px com aria-label e ícone aria-hidden; o rótulo visual só existe quando aberto (nada de texto visível por padrão)", () => {
    const h = html(true);
    const link = tag(h, /<a\b[^>]*href="\/admin\/seguranca"[^>]*>/);
    expect(link).toMatch(/aria-label="Segurança"/);
    expect(link).toMatch(/\bh-10\b/); expect(link).toMatch(/\bw-10\b/);
    const botao = tag(h, /<button\b[^>]*type="submit"[^>]*>/);
    expect(botao).toMatch(/aria-label="Sair"/);
    expect(botao).toMatch(/\bh-10\b/); expect(botao).toMatch(/\bw-10\b/);
    expect(h.match(/<svg\b[^>]*aria-hidden="true"/g) ?? []).toHaveLength(2);
    expect(h).not.toMatch(/>(Segurança|Sair)</);                       // sem texto no DOM enquanto fechado: o nome vem do aria-label
  });
  it("os dois alvos ficam a 8 px um do outro (menos toque por engano em 'Sair', que encerra a sessão)", () => {
    expect(html(true)).toMatch(/flex flex-col items-center gap-2/);
  });
  it("o recolhido NÃO repete o texto cortado: nada de 'ui-link' e só os dois ícones", () => {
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
  it("contraste, claro e escuro: o ícone (text-ad-ink-2) sobre a barra (--ad-subtle) e o rótulo (text-ad-ink sobre bg-ad-raised) são ≥ 4,5:1 (WCAG 1.4.11 pede 3:1 do ícone)", () => {
    expect(html(true)).toMatch(/text-ad-ink-2/);
    const bloco = (abre: string, de = 0) => { const i = css.indexOf(abre, de); expect(i, abre).toBeGreaterThanOrEqual(0); let d = 0; let k = css.indexOf("{", i); const ini = k; for (; k < css.length; k++) { if (css[k] === "{") d++; else if (css[k] === "}" && --d === 0) break; } return css.slice(ini + 1, k); };
    const tok = (b: string, n: string) => { const m = b.match(new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`)); expect(m, n).not.toBeNull(); return m![1]; };
    const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const claro = bloco("\n.adm {"); const escuro = bloco("  .adm {", css.indexOf("@media (prefers-color-scheme: dark) {\n  .adm {"));
    for (const b of [claro, escuro]) {
      expect(ratio(tok(b, "--ad-ink-2"), tok(b, "--ad-subtle"))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(tok(b, "--ad-ink"), tok(b, "--ad-raised"))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("rótulo do ícone — WCAG 1.4.13 (conteúdo que aparece no foco ou no hover): sobrevoável, dispensável e persistente", () => {
  beforeAll(async () => { rot = await import("../account-actions-compact"); });
  const passa = (...eventos: Parameters<Rot["rotuloReducer"]>[1][]) => eventos.reduce(rot.rotuloReducer, rot.rotuloInicial);

  it("começa fechado; o mouse (entrar/sair) e o foco por teclado (focar/desfocar) abrem e fecham", () => {
    expect(rot.rotuloAberto(rot.rotuloInicial)).toBe(false);
    expect(rot.rotuloAberto(passa("entrou"))).toBe(true);
    expect(rot.rotuloAberto(passa("entrou", "saiu"))).toBe(false);
    expect(rot.rotuloAberto(passa("focou"))).toBe(true);
    expect(rot.rotuloAberto(passa("focou", "desfocou"))).toBe(false);
  });
  it("persistente: com foco E mouse, tirar um só dos dois não fecha (o outro ainda vale)", () => {
    expect(rot.rotuloAberto(passa("focou", "entrou", "saiu"))).toBe(true);
    expect(rot.rotuloAberto(passa("focou", "entrou", "desfocou"))).toBe(true);
  });
  it("dispensável: Esc fecha SEM mover o foco nem o ponteiro, e só volta num novo foco ou numa nova entrada do mouse", () => {
    const comMouse = passa("entrou", "esc");
    expect(rot.rotuloAberto(comMouse)).toBe(false); expect(comMouse.hover).toBe(true);                // o ponteiro continua lá e o rótulo continua fechado
    expect(rot.rotuloAberto(passa("entrou", "esc", "saiu", "entrou"))).toBe(true);
    const comFoco = passa("focou", "esc");
    expect(rot.rotuloAberto(comFoco)).toBe(false); expect(comFoco.foco).toBe(true);                    // o foco continua lá
    expect(rot.rotuloAberto(passa("focou", "esc", "desfocou", "focou"))).toBe(true);
  });
  it("Esc dado com foco e mouse juntos vale até os DOIS saírem (tirar o mouse não reabre enquanto o foco fica)", () => {
    const s = passa("focou", "entrou", "esc", "saiu");
    expect(rot.rotuloAberto(s)).toBe(false);
    expect(rot.rotuloAberto(rot.rotuloReducer(s, "desfocou"))).toBe(false);
    expect(rot.rotuloAberto(passa("focou", "entrou", "esc", "saiu", "desfocou", "focou"))).toBe(true);   // saiu de tudo e voltou: abre de novo
  });
  it("o código liga cada evento ao estado certo: o rótulo mora DENTRO do invólucro que escuta o ponteiro, sem vão (pl-2) e sem pointer-events-none; só mouse de verdade e foco de teclado abrem; o Esc vale na janela e o ouvinte sai na limpeza", () => {
    const fonte = ler("src/components/admin/account-actions-compact.tsx");
    expect(fonte.startsWith('"use client";')).toBe(true);
    // cada evento do invólucro → o evento certo do estado (trocar "saiu" por "desfocou" no JSX deixa de passar)
    expect(fonte).toMatch(/onPointerEnter=\{\(e\) => \{ if \(e\.pointerType === "mouse"\) enviar\("entrou"\); \}\}/);
    expect(fonte).toMatch(/onPointerLeave=\{\(\) => enviar\("saiu"\)\}/);
    expect(fonte).toMatch(/onFocus=\{\(e\) => \{ if \(focoDeTeclado\(e\.target as HTMLElement\)\) enviar\("focou"\); \}\}/);
    expect(fonte).toMatch(/onBlur=\{\(\) => enviar\("desfocou"\)\}/);
    // o rótulo: depois do conteúdo, dentro do MESMO invólucro (antes do fechamento dele), aria-hidden, encostado no ícone (pl-2)
    expect(fonte).toMatch(/<div className="relative"[\s\S]*?onBlur=\{\(\) => enviar\("desfocou"\)\}>\s*\{children\}\s*\{aberto && \(\s*<span aria-hidden="true" className="[^"]*\bpl-2\b[^"]*">[\s\S]*?<\/span>\s*\)\}\s*<\/div>/);
    expect(fonte).not.toMatch(/pointer-events-none/);
    // Esc na janela só enquanto aberto, e o ouvinte sai na limpeza do efeito
    expect(fonte).toMatch(/if \(!aberto\) return;[\s\S]*window\.addEventListener\("keydown", aoTecla\);\s*return \(\) => window\.removeEventListener\("keydown", aoTecla\);[\s\S]*\[aberto\]/);
    expect(fonte).toMatch(/e\.key === "Escape"\) enviar\("esc"\)/);
    // só foco de teclado (clique de mouse num botão não conta); navegador sem o seletor: plano B (qualquer foco abre)
    expect(fonte).toMatch(/try \{ return el\.matches\(":focus-visible"\); \} catch \{ return true; \}/);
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
  it("a coluna recolhida fica acima do conteúdo da página (z-20; o mais alto do conteúdo é o z-10 de tabelas e cabeçalhos): o rótulo abre para fora dela", () => {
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
