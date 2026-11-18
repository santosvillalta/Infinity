import { describe, expect, it } from "vitest";
import { counterLabel, isDoubleTap, pointFraction, stepIndex, swipeDelta, SWIPE_MIN_PX } from "../photo-viewer-model";

describe("ampliar foto — regras puras", () => {
  it("navegação é circular (1ª ↔ última) e aguenta lista vazia", () => {
    expect(stepIndex(0, 1, 5)).toBe(1);
    expect(stepIndex(4, 1, 5)).toBe(0);
    expect(stepIndex(0, -1, 5)).toBe(4);
    expect(stepIndex(2, -7, 5)).toBe(0);
    expect(stepIndex(3, 1, 0)).toBe(0);
    expect(stepIndex(0, 1, 1)).toBe(0);
  });
  it("contador é '2 de 5' (índice 1-based)", () => {
    expect(counterLabel(0, 5)).toBe("1 de 5");
    expect(counterLabel(1, 5)).toBe("2 de 5");
  });
  it("deslize: esquerda = próxima, direita = anterior; curto ou mais vertical que horizontal não troca de foto", () => {
    expect(swipeDelta(-120, 10)).toBe(-1);
    expect(swipeDelta(120, -10)).toBe(1);
    expect(swipeDelta(SWIPE_MIN_PX - 1, 0)).toBe(0);
    expect(swipeDelta(-80, 90)).toBe(0);      // rolagem diagonal/vertical
    expect(swipeDelta(-80, 60)).toBe(0);      // ainda mais vertical que 1,5× o horizontal
    expect(swipeDelta(0, 0)).toBe(0);
  });
  it("duplo toque: rápido e no mesmo lugar; lento, longe ou sem toque anterior não vale", () => {
    const a = { t: 1000, x: 100, y: 100 };
    expect(isDoubleTap(a, { t: 1200, x: 110, y: 105 })).toBe(true);
    expect(isDoubleTap(a, { t: 1500, x: 100, y: 100 })).toBe(false);
    expect(isDoubleTap(a, { t: 1100, x: 200, y: 100 })).toBe(false);
    expect(isDoubleTap(null, a)).toBe(false);
  });
  it("ponto do zoom fica entre 0 e 1 (área sem tamanho → centro)", () => {
    expect(pointFraction(50, 200)).toBe(0.25);
    expect(pointFraction(-30, 200)).toBe(0);
    expect(pointFraction(999, 200)).toBe(1);
    expect(pointFraction(10, 0)).toBe(0.5);
  });
});
