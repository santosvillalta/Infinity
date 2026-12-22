import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductGallery, type GalleryVideo } from "../product-gallery";

/** Vídeo na galeria do produto (Arq 52, docs/03-funcionalidades/VIDEO_NO_PRODUTO.md): depois das fotos, nunca a 1ª mídia nem o LCP. */
const photos = [{ url: "/uploads/f1.jpg", alt: "Foto 1" }, { url: "/uploads/f2.jpg", alt: "Foto 2" }];
const vids: GalleryVideo[] = [
  { id: "11111111-1111-4111-8111-111111111111", src: "/produto-video/11111111-1111-4111-8111-111111111111", poster: "/produto-video/11111111-1111-4111-8111-111111111111?v=capa&c=abc", width: 540, height: 960, durationMs: 9000, alt: "Instalação do módulo" },
  { id: "22222222-2222-4222-8222-222222222222", src: "/produto-video/22222222-2222-4222-8222-222222222222", poster: "/produto-video/22222222-2222-4222-8222-222222222222?v=capa", width: 540, height: 960, durationMs: 6000, alt: "Teste de brilho" },
];
const render = (images: typeof photos, videos?: GalleryVideo[]) => renderToStaticMarkup(createElement(ProductGallery, { images, videos, name: "Módulo P3.9", art: "receiver" as never }));
const src = readFileSync(path.join(__dirname, "..", "product-gallery.tsx"), "utf8");

describe("galeria com vídeo", () => {
  it("sem vídeo, a galeria é a de sempre: nenhuma miniatura de vídeo e o rótulo antigo do grupo", () => {
    const html = render(photos);
    expect(html).not.toMatch(/Vídeo \d/);
    expect(html).toContain('aria-label="Fotos do produto"');
    expect(html).toBe(render(photos, []));                          // lista vazia = idêntico a não passar nada
  });
  it("com vídeos: as miniaturas de foto vêm primeiro e as de vídeo DEPOIS, com ▶ e nome acessível; a mídia mostrada é a 1ª FOTO", () => {
    const html = render(photos, vids);
    expect(html).toContain('aria-label="Fotos e vídeos do produto"');
    const iFoto2 = html.indexOf('aria-label="Foto 2 de 2"'); const iVid1 = html.indexOf('aria-label="Vídeo 1 de 2: Instalação do módulo"'); const iVid2 = html.indexOf('aria-label="Vídeo 2 de 2: Teste de brilho"');
    expect(iFoto2).toBeGreaterThan(-1); expect(iVid1).toBeGreaterThan(iFoto2); expect(iVid2).toBeGreaterThan(iVid1);
    expect(html).toContain('src="/uploads/f1.jpg"');                // a foto principal (a do LCP) continua sendo a mostrada
    expect(html).toContain('fetchPriority="high"');                 // e é ela quem tem a prioridade
    expect(html).not.toContain("<video");                           // o vídeo nem entra na página até alguém escolher a miniatura
    expect(html).toContain("Clique para ampliar");                  // foto principal ainda amplia
  });
  it("sem nenhuma foto o vídeo não aparece (o vídeo nunca é a 1ª mídia): fica a ilustração", () => {
    const html = render([], vids);
    expect(html).toContain("Ilustração — foto do produto em breve");
    expect(html).not.toContain("Vídeo 1");
    expect(html).not.toContain("<video");
  });
  it("garantias do código: vídeo escolhido usa o ScrollVideo (mesmas regras), sem botão de ampliar por cima, e nunca vira a foto da ampliação", () => {
    expect(src).toMatch(/video\s*\?\s*<ScrollVideo key=\{video\.id\}/);
    expect(src).toContain('fit="contain"');
    expect(src).toContain("const videos = images.length ? allVideos : [];");
    expect(src).toMatch(/const current = video \? undefined : images\[index\]/);       // com vídeo na tela, `current` (foto) não existe → sem botão de ampliar
    expect(src).toContain("const go = (i: number) => setIndex((i + total) % total);");  // setas ←/→ passam por fotos e vídeos
    expect(src).not.toMatch(/autoPlay|<video/);                                          // quem toca é o ScrollVideo, não esta galeria
  });
});
