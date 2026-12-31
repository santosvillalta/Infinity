/** B1 da r308 — o aviso do carrinho guardado para atravessar uma recarga: prazo curto e nada de peça que saiu do carrinho. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetNotInCart, keepError, keepLost, takeKeptError, takeKeptLost } from "../kept-notices";

const data = new Map<string, string>();
const storage = {
  get length() { return data.size; },
  key: (i: number) => [...data.keys()][i] ?? null,
  getItem: (k: string) => data.get(k) ?? null,
  setItem: (k: string, v: string) => { data.set(k, v); },
  removeItem: (k: string) => { data.delete(k); },
};
const MIN = 60_000;

beforeEach(() => { data.clear(); vi.stubGlobal("sessionStorage", storage); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-10T12:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("aviso guardado do carrinho", () => {
  it("é entregue uma vez só, dentro de 10 minutos", () => {
    keepError("a", "falhou"); keepLost("b", 3);
    vi.advanceTimersByTime(9 * MIN);
    expect(takeKeptError("a")).toBe("falhou");
    expect(takeKeptError("a")).toBeNull();
    expect(takeKeptLost()).toEqual([["b", 3]]);
    expect(takeKeptLost()).toEqual([]);
  });
  it("vencido não volta", () => {
    keepError("a", "falhou"); keepLost("b", null);
    vi.advanceTimersByTime(11 * MIN);
    expect(takeKeptError("a")).toBeNull();
    expect(takeKeptLost()).toEqual([]);
    expect(data.size).toBe(0);
  });
  it("o que é de peça fora do carrinho é apagado; o resto fica", () => {
    keepError("fora", "x"); keepLost("fora", null); keepError("dentro", "y"); data.set("outra-coisa", "1");
    forgetNotInCart(["dentro"]);
    expect([...data.keys()].sort()).toEqual(["infinity:erro-carrinho:dentro", "outra-coisa"]);
  });
  it("guardado num formato antigo ou estragado é descartado, sem quebrar", () => {
    data.set("infinity:erro-carrinho:a", "texto solto"); data.set("infinity:perdido-carrinho:b", "3");
    expect(takeKeptError("a")).toBeNull();
    expect(takeKeptLost()).toEqual([]);
  });
  it("sem armazenamento no navegador, nada quebra", () => {
    vi.stubGlobal("sessionStorage", undefined);
    keepError("a", "x"); keepLost("a", 1); forgetNotInCart([]);
    expect(takeKeptError("a")).toBeNull();
    expect(takeKeptLost()).toEqual([]);
  });
});
