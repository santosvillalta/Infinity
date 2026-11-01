import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
// o componente usa JSX com o transformador clássico: precisa do React global (como no build do Next)
(globalThis as { React?: unknown }).React = React;
const { JsonLd } = await import("../json-ld");

/** B-5 da revisão do #207: texto vindo do painel (nome, endereço, link) nunca fecha o <script> do JSON-LD. */
describe("JsonLd — injeção por texto do painel", () => {
  const ATAQUE = "</script><script>alert(1)</script>";
  const html = renderToStaticMarkup(React.createElement(JsonLd, { data: [{ "@type": "Organization", name: ATAQUE, address: { streetAddress: ATAQUE }, sameAs: [`https://x.exemplo.com/${ATAQUE}`] }] }));

  it("o texto malicioso não fecha o script nem abre outro", () => {
    expect(html).not.toContain("</script><script>");
    expect(html).not.toContain("<script>alert(1)");
    expect((html.match(/<script/g) ?? []).length).toBe(1);        // um único <script type="application/ld+json">
    expect((html.match(/<\/script>/g) ?? []).length).toBe(1);     // e um único fechamento: o do próprio componente
  });
  it("o conteúdo continua sendo JSON válido e igual ao original depois de lido", () => {
    const corpo = /<script[^>]*>([\s\S]*)<\/script>/.exec(html)![1];
    const lido = JSON.parse(corpo.replace(/&quot;/g, '"')) as { name: string };
    expect(lido.name).toBe(ATAQUE);
  });
});
