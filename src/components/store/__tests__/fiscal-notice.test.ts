/**
 * Nota fiscal sob pedido — o aviso renderizado (revisão do PR #35, MÉDIA-1). No checkout, "página de Atendimento" abre em
 * OUTRA aba (o cliente não perde o pedido em andamento) e o leitor de tela é avisado; na página do pedido, mesma aba.
 * O link do WhatsApp sempre abre fora e só existe quando há número. Renderização real do componente (react-dom/server).
 */
import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const { createElement } = React;
// o Vitest transforma o .tsx do componente com JSX clássico (`React.createElement`): o mesmo React, global só neste teste
(globalThis as unknown as { React: typeof React }).React = React;

const { FiscalNotice } = await import("../fiscal-notice");
const WA = "https://wa.me/5511999990000";
const html = (p: { whatsappUrl: string | null; newTab?: boolean }) => renderToStaticMarkup(createElement(FiscalNotice, p));
const support = (h: string) => /<a [^>]*href="\/institucional\/contato"[^>]*>[\s\S]*?<\/a>/.exec(h)?.[0] ?? "";

describe("aviso de nota fiscal sob pedido (componente)", () => {
  it("checkout (`newTab`): Atendimento em nova aba, com aviso para leitor de tela", () => {
    const a = support(html({ whatsappUrl: WA, newTab: true }));
    expect(a).toMatch(/target="_blank"/);
    expect(a).toMatch(/rel="noopener"/);
    expect(a).toContain("(abre em nova aba)");
  });

  it("página do pedido: Atendimento na mesma aba, sem o aviso", () => {
    const a = support(html({ whatsappUrl: WA }));
    expect(a).not.toMatch(/target=/);
    expect(a).not.toContain("nova aba");
  });

  it("WhatsApp só com número; quando existe, abre fora e avisa", () => {
    expect(html({ whatsappUrl: null })).not.toMatch(/WhatsApp|wa\.me/);
    const h = html({ whatsappUrl: WA });
    expect(h).toMatch(new RegExp(`<a href="${WA.replace(/\./g, "\\.")}" target="_blank" rel="noopener noreferrer"[^>]*>pelo WhatsApp<span class="sr-only"> \\(abre em nova aba\\)</span></a>`));
  });
});
