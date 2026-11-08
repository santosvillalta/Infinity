/**
 * Capa automática do vídeo (TRABALHOS_E_MANUTENCAO.md §12) — as partes PURAS, sem navegador: quais instantes tentar e quando um quadro
 * é "vazio" (preto, transparente ou de uma cor só). O caminho com `<video>` + canvas é provado pelo E2E (Chrome, computador e celular).
 */
import { describe, expect, it } from "vitest";
import { frameIsBlank, posterTimes } from "../video-poster";

/** miniatura 32×18 RGBA preenchida por uma função (x, y) → [r, g, b, a] */
const thumb = (px: (x: number, y: number) => [number, number, number, number]) => {
  const out: number[] = [];
  for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) out.push(...px(x, y));
  return out;
};

describe("posterTimes: instantes tentados para a capa", () => {
  it("começa em ~1 s, depois 0,5 s, 2 s, ¼ e ½ do vídeo — sem repetir e sempre dentro do vídeo", () => {
    expect(posterTimes(20)).toEqual([1, 0.5, 2, 5, 10, 0.1]);
    for (const d of [0.3, 0.8, 1, 1.5, 2.5, 60]) for (const t of posterTimes(d)) { expect(t).toBeGreaterThanOrEqual(0); expect(t).toBeLessThan(d); }
    const short = posterTimes(0.8);
    expect(new Set(short).size).toBe(short.length);
  });
  it("o vídeo de exemplo do E2E (2,5 s, preto até 1,2 s) chega a um instante com imagem antes de esgotar as tentativas", () => {
    expect(posterTimes(2.5).some((t) => t > 1.2)).toBe(true);
  });
  it("duração desconhecida (NaN/Infinity, comum no Safari antes de carregar) não quebra: tenta os instantes fixos", () => {
    expect(posterTimes(Number.NaN)).toEqual([1, 0.5, 0.1]);
    expect(posterTimes(Number.POSITIVE_INFINITY)).toEqual([1, 0.5, 0.1]);
    expect(posterTimes(0)).toEqual([1, 0.5, 0.1]);
  });
});

describe("frameIsBlank: pula quadro preto ou vazio", () => {
  it("preto, quase preto, transparente (quadro ainda não decodificado) e cinza chapado = vazio", () => {
    expect(frameIsBlank(thumb(() => [0, 0, 0, 255]))).toBe(true);
    expect(frameIsBlank(thumb((x) => [x % 2 ? 12 : 4, 6, 6, 255]))).toBe(true);
    expect(frameIsBlank(thumb(() => [200, 50, 50, 0]))).toBe(true);
    expect(frameIsBlank(thumb(() => [128, 128, 128, 255]))).toBe(true);
    expect(frameIsBlank([])).toBe(true);
  });
  it("imagem de verdade (painel com LEDs coloridos, ou escura mas com detalhe) = usa", () => {
    expect(frameIsBlank(thumb((x, y) => [(x * 37) % 255, (y * 53) % 255, ((x + y) * 29) % 255, 255]))).toBe(false);
    expect(frameIsBlank(thumb((x, y) => ((x + y) % 4 === 0 ? [240, 220, 40, 255] : [20, 22, 26, 255])))).toBe(false);
  });
});
