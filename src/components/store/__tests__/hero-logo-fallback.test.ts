import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

// Sem DOM no projeto: os ganchos do React são trocados por versões que guardam o estado, para rodar o componente e os efeitos à mão.
const react = vi.hoisted(() => ({ states: [] as unknown[], refs: [] as { current: unknown }[], effects: [] as (() => unknown)[], s: 0, r: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (init: unknown) => { const i = react.s++; if (!(i in react.states)) react.states[i] = init; return [react.states[i], (v: unknown) => { react.states[i] = v; }]; },
  useRef: (init: unknown) => (react.refs[react.r++] ??= { current: init }),
  useEffect: (f: () => unknown) => { react.effects.push(f); },
}));
const engine = vi.hoisted(() => ({ mounts: 0, fail: undefined as undefined | (() => void) }));
vi.mock("../hero-logo/logo-light", () => ({
  mountLogoLight: (_c: unknown, _env: unknown, onFail?: () => void) => { engine.mounts++; engine.fail = onFail; return Object.assign(() => {}, { setPaused: () => {} }); },
}));
import { HeroLogoLight } from "../hero-logo/hero-logo-light";

const render = () => { react.s = 0; react.r = 0; react.effects.length = 0; return HeroLogoLight({}) as ReactElement; };
afterEach(() => vi.unstubAllGlobals());

describe("reserva da arte do topo (R-239b)", () => {
  it("se o desenho avisa que quebrou, entra a logo parada, sem botão, e não tenta ligar de novo", async () => {
    let idle = () => {}, phoneChange = () => {}, isPhone = false;
    vi.stubGlobal("window", {
      matchMedia: (q: string) => ({ get matches() { return q.includes("max-width") && isPhone; }, removeEventListener: () => {},
        addEventListener: (_: string, f: () => void) => { if (q.includes("max-width")) phoneChange = f; } }),
      requestIdleCallback: (f: () => void) => { idle = f; return 1; }, cancelIdleCallback: () => {},
    });
    render(); react.refs[0].current = {}; react.effects[0]();
    idle(); await vi.dynamicImportSettled();
    expect(engine.mounts).toBe(1);
    expect(renderToStaticMarkup(render())).toContain("<button");       // ligado: tem o botão de pausa

    engine.fail?.();
    const html = renderToStaticMarkup(render());
    expect(html).not.toContain("<canvas"); expect(html).not.toContain("<button");
    expect(html).toContain("md:flex"); expect(html).toContain("<svg");  // a logo parada de sempre

    isPhone = true; phoneChange(); isPhone = false; phoneChange(); idle(); await vi.dynamicImportSettled();
    expect(engine.mounts).toBe(1);
  });
});
