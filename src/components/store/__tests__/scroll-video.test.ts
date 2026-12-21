import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** Vídeo que toca ao rolar (Projetos, 21/12/2026): tocar e pausar são o MESMO botão; sem som; sem baixar nada antes da hora. */
describe("componente ScrollVideo", () => {
  const src = readFileSync("src/components/store/scroll-video.tsx", "utf8");
  it("um único <button>, com aria-pressed e rótulo que muda (foco não se perde)", () => {
    expect(src.match(/<button\b/g)).toHaveLength(1);
    expect(src).toMatch(/aria-pressed=\{playing\}/);
    expect(src).toMatch(/Pausar o vídeo/); expect(src).toMatch(/Tocar o vídeo/);
  });
  it("sem som, no quadro do iPhone, sem baixar antes (preload none) e sem controles nativos nem loop do navegador", () => {
    for (const a of ["muted", "playsInline", 'preload="none"']) expect(src).toContain(a);
    expect(src).not.toMatch(/\bautoPlay\b|\bcontrols\b|\bloop\b(?!s)/);
  });
  it("capa é imagem (o vídeo nunca é o LCP) e o arquivo só recebe src perto da tela", () => {
    expect(src).toMatch(/<SafeImg src=\{poster\}[^>]*loading="lazy"/);
    expect(src).not.toMatch(/poster=\{/);
    expect(src).toMatch(/ensureSrc\(i, "metadata"\)/);
  });
  it("pausa com a aba escondida, ao sair da tela e trata o navegador que recusa", () => {
    expect(src).toContain("visibilitychange"); expect(src).toContain("NotAllowedError"); expect(src).toContain("IntersectionObserver");
  });
});

describe("foco do botão do vídeo (WCAG 2.4.7, r255 V-1)", () => {
  const src = readFileSync("src/components/store/scroll-video.tsx", "utf8");
  it("o contorno de foco fica POR DENTRO da caixa (overflow-hidden cortaria o de fora) e vence o foco global do site", () => {
    expect(src).toContain("focus-visible:!outline-offset-[-6px]");
    expect(src).toContain("focus-visible:!outline-white");
    expect(src).toMatch(/className=\{`\$\{FOCUS\} /);          // vale para os três estados do botão
  });
});
