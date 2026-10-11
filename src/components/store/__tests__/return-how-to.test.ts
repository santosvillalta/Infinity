/**
 * R-103, ajuste do dono (11/10): "Como fazer a devolução" — botão (sem hover) que abre uma janela nativa (<dialog>, acessível:
 * título ligado, foco preso e Esc pelo navegador) com o passo a passo. Renderização real (react-dom/server).
 */
import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;
vi.mock("@/app/(storefront)/minha-conta/pedidos/[numero]/actions", () => ({ requestAfterSalesAction: vi.fn() }));
const { ReturnHowTo } = await import("../account/after-sales-ui");

describe("ReturnHowTo", () => {
  it("botão de verdade (type=button) + <dialog> com título ligado, os 5 passos em lista ordenada e o botão de fechar", () => {
    const h = renderToStaticMarkup(createElement(ReturnHowTo));
    const gatilho = /<button([^>]*)>(.*?)<\/button>/.exec(h)!;                     // o 1º botão é o que abre a janela
    expect(gatilho[1]).toContain('type="button"');
    expect(gatilho[2]).toContain("Como fazer a devolução");                          // revisão do delta (B-3): o rótulo é do BOTÃO
    expect(h).toMatch(/<dialog[^>]*aria-labelledby="([^"]+)"/);
    const id = /<dialog[^>]*aria-labelledby="([^"]+)"/.exec(h)![1];
    expect(h).toContain(`id="${id}"`);
    expect((h.match(/<li/g) ?? []).length).toBe(5);
    expect(h).toMatch(/<ol/);
    expect(h).toMatch(/Fechar/);
  });
});
