import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductGallery } from "../product-gallery";

const render = (images: { url: string; alt: string | null }[]) =>
  renderToStaticMarkup(createElement(ProductGallery, { images, name: "Receiving card DH7508", art: "receiver" as never }));
const five = Array.from({ length: 5 }, (_, i) => ({ url: `/uploads/f${i + 1}.jpg`, alt: `Foto ${i + 1}` }));
const src = (f: string) => readFileSync(path.join(__dirname, "..", f), "utf8");

describe("página do produto — clicar na foto para ampliar (pedido do dono, 17/11/2026)", () => {
  it("a foto principal é um botão 'Ampliar foto' com a dica sempre visível (sem depender de hover)", () => {
    const html = render(five);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('<span class="sr-only">: Foto 1</span>');   // o nome acessível leva o texto visível + a foto (WCAG 2.5.3)
    expect(html).toContain("cursor-zoom-in");
    expect(html).toContain("Toque para ampliar");      // celular
    expect(html).toContain("Clique para ampliar");     // computador
    expect(html).not.toMatch(/group-hover|hover:opacity-0|hidden group-hover/);   // dica nunca escondida atrás de hover
  });
  it("uma foto só também amplia", () => {
    expect(render([five[0]])).toContain("Clique para ampliar");
  });
  it("sem foto (ilustração) não existe botão de ampliar", () => {
    const html = render([]);
    expect(html).not.toContain("para ampliar");
    expect(html).toContain("Ilustração — foto do produto em breve");
  });
  it("a tela cheia NÃO está no HTML da página: só existe depois do clique (foto grande não pesa na carga)", () => {
    const html = render(five);
    expect(html).not.toContain("<dialog");
    expect(html).not.toContain("Foto ampliada");
  });
});

describe("ampliar foto — garantias do código", () => {
  const viewer = src("photo-viewer.tsx");
  it("usa a janela nativa (foco preso, fundo inerte, Esc) e devolve o foco ao botão", () => {
    expect(viewer).toContain("showModal()");
    expect(viewer).toContain("aria-label={`Foto ampliada:");
    expect(src("product-gallery.tsx")).toContain("(opener.current ?? frame.current)?.focus()");
  });
  it("trava a rolagem do fundo e restaura o valor anterior ao fechar", () => {
    expect(viewer).toMatch(/html\.style\.overflow = "hidden"/);
    expect(viewer).toMatch(/html\.style\.overflow = prev\.h/);
  });
  it("botão Voltar do celular fecha a ampliação (uma entrada de histórico, desfeita ao fechar)", () => {
    expect(viewer).toContain("history.pushState");
    expect(viewer).toContain('addEventListener("popstate"');
    expect(viewer).toContain("history.back()");
  });
  it("sem dependência nova, sem domínio externo e sem estilo inline (CSP)", () => {
    expect(viewer).not.toMatch(/https?:\/\//);
    expect(viewer).not.toMatch(/\sstyle=\{?\{/);
    const imports = [...viewer.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    expect(imports.every((i) => i.startsWith(".") || ["react", "lucide-react"].includes(i))).toBe(true);
  });
  it("controles com rótulo e alvo de toque de 44 px", () => {
    for (const l of ["Fechar foto ampliada", "Foto anterior", "Próxima foto", "Aproximar foto", "Afastar foto"]) expect(viewer).toContain(l);
    expect(viewer).toContain("h-11 w-11");
  });
});
