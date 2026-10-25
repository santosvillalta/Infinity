import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** Vídeo dos Trabalhos (revisão do #129, MÉDIA): tocar e pausar são o MESMO botão — o foco não se perde ao trocar de estado. */
describe("vídeo dos Trabalhos", () => {
  const src = readFileSync("src/components/store/portfolio-video.tsx", "utf8");
  it("um único <button>, com aria-pressed e rótulo que muda", () => {
    expect(src.match(/<button\b/g)).toHaveLength(1);
    expect(src).toMatch(/aria-pressed=\{playing\}/);
    expect(src).toMatch(/Pausar o vídeo/); expect(src).toMatch(/Tocar o vídeo/);
  });
  it("sem som, em repetição, no próprio quadro do iPhone e sem baixar o vídeo antes de tocar", () => {
    for (const a of ["muted", "loop", "playsInline", 'preload="metadata"']) expect(src).toContain(a);
    expect(src).not.toMatch(/autoPlay|controls/);
  });
});
