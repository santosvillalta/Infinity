/** Desenho dos blocos e ligações com a loja (sem banco). */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { composeSitemap } from "@/modules/seo/seo.service";
import { GuideBlocks } from "@/components/store/guides/guide-blocks";
import type { ResolvedBlock } from "../guides.public-repo";

const html = (blocks: ResolvedBlock[]) => renderToStaticMarkup(createElement(GuideBlocks, { blocks }));
const src = (f: string) => readFileSync(f, "utf8");

describe("guias: desenho dos blocos", () => {
  it("texto sai escapado; *negrito* e `código` viram marcação da própria loja", () => {
    const out = html([{ type: "paragraph", text: "a *b* `c` \"d\" & e" }]);
    expect(out).toContain("<strong>b</strong>");
    expect(out).toContain("<code>c</code>");
    expect(out).toContain("&quot;d&quot; &amp; e");
  });
  it("tabela com cabeçalho e rótulo por célula (no celular vira cartões, sem rolagem lateral)", () => {
    const out = html([{ type: "table", head: ["O que você vê", "Por onde começar"], rows: [["Um ponto", "O LED"]] }]);
    expect(out).toContain('<th scope="col"');
    expect(out).toContain('<th scope="row"');
    expect(out).toContain('data-label="Por onde começar"');
  });
  it("link para fora (WhatsApp) abre em nova aba sem referência; link da loja é interno; lista vazia não desenha nada", () => {
    const out = html([{ type: "links", title: "Peças", items: [{ label: "Fontes", href: "/c/fontes" }, { label: "Foto", href: "https://wa.me/55" }] }]);
    expect(out).toContain('href="/c/fontes"');
    expect(out).toMatch(/href="https:\/\/wa\.me\/55" target="_blank" rel="noopener noreferrer"/);
    expect(html([{ type: "links", title: "Peças", items: [] }])).toBe("");
  });
  it("botão sem destino (WhatsApp não configurado) não sai; o texto do aviso fica", () => {
    const out = html([{ type: "notice", tone: "info", title: "Não achou?", text: "Mande a foto.", button: null }]);
    expect(out).toContain("Mande a foto.");
    expect(out).not.toContain("<a");
  });
  it("desenho dos pontos tem nome para leitor de tela", () => {
    const out = html([{ type: "dots", caption: "Ilustração", figures: [{ label: "P2.5", spacing: "close" }, { label: "P4", spacing: "wide" }] }]);
    expect(out).toContain('aria-label="P2.5: pontos mais juntos"');
    expect(out).toContain('aria-label="P4: pontos mais afastados"');
  });
});

describe("guias: ligações com a loja", () => {
  const vazio = { products: [], categories: [], institutional: [] };
  it("sitemap: /guias e cada guia só com guia publicado", () => {
    expect(composeSitemap(vazio).some((e) => e.url.includes("/guias"))).toBe(false);
    const urls = composeSitemap({ ...vazio, guides: [{ slug: "a", updatedAt: new Date("2026-12-23") }] }).map((e) => e.url.replace(/^https?:\/\/[^/]+/, ""));
    expect(urls).toContain("/guias");
    expect(urls).toContain("/guias/a");
  });
  it("rodapé, Manutenção e categoria perguntam à leitura pública; o feed e a página de produto não mudam", () => {
    expect(src("src/app/(storefront)/layout.tsx")).toContain("footerGuideLabel(");
    expect(src("src/app/(storefront)/manutencao/page.tsx")).toContain("maintenanceGuides(");
    expect(src("src/app/(storefront)/c/[slug]/page.tsx")).toContain("categoryGuideLines(");
    expect(src("src/app/(storefront)/p/[slug]/page.tsx")).not.toMatch(/guide/i);
  });
  it("as páginas novas usam a porta de indexação (nada de robots escrito à mão) e redirecionam endereço antigo", () => {
    const page = src("src/app/(storefront)/guias/[slug]/page.tsx");
    expect(page).toContain("permanentRedirect(");
    expect(page).toContain("notFound()");
    for (const f of [page, src("src/app/(storefront)/guias/page.tsx")]) {
      expect(f).toContain("pageMetadata(");
      expect(f).toContain('dynamic = "force-dynamic"');
    }
  });
});
