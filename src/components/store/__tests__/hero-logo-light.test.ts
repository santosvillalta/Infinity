import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HeroLogoLight, HERO_ART_ON_PHONE } from "../hero-logo/hero-logo-light";
import { dashFromCenter, drawLogoFrame, layoutFor, mountLogoLight, PATH_LEN, type LogoEnv } from "../hero-logo/logo-light";

/** contexto 2D falso: aceita qualquer chamada e conta os traços desenhados */
function fakeCtx(counter: { strokes: number }) {
  const store: Record<string, unknown> = { filter: "none" };
  const grad = { addColorStop() {} };
  return new Proxy(store, {
    get(o, k: string) {
      if (k in o) return o[k];
      if (k === "stroke") return () => { counter.strokes++; };
      if (k.startsWith("create")) return () => grad;
      return () => {};
    },
    set(o, k: string, v) { o[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}
function fakeEnv(opts: { reduce: boolean; dark?: boolean }) {
  const counter = { strokes: 0, rafs: 0, cancels: 0 };
  const listeners: Record<string, () => void> = {};
  const mq = (q: string) => ({
    matches: q.includes("reduced-motion") ? opts.reduce : q.includes("color-scheme") ? !!opts.dark : false,
    addEventListener: (_: "change", f: () => void) => { listeners[q] = f; }, removeEventListener: () => {},
  });
  const canvas = () => ({ width: 0, height: 0, clientWidth: 560, getContext: () => fakeCtx(counter) }) as unknown as HTMLCanvasElement;
  const env: LogoEnv = {
    matchMedia: mq, requestAnimationFrame: () => ++counter.rafs, cancelAnimationFrame: () => { counter.cancels++; },
    now: () => 0, dpr: () => 2, isHidden: () => false, onVisibility: () => () => {},
    createCanvas: (w, h) => Object.assign(canvas(), { width: w, height: h }), makePath: () => ({}) as Path2D,
  };
  return { env, counter, canvas: canvas(), listeners };
}
/** ambiente com observadores falsos: dá para simular canvas fora da tela, aba escondida e contar os `disconnect` */
function fakeEnvWithObservers() {
  const base = fakeEnv({ reduce: false });
  const o = { visible: (() => {}) as (v: boolean) => void, sized: () => {}, tabChange: () => {}, hidden: false, disconnects: 0, frame: null as null | ((now: number) => void) };
  base.env.requestAnimationFrame = (f) => { o.frame = f; return ++base.counter.rafs; };
  base.env.isHidden = () => o.hidden;
  base.env.onVisibility = (f) => { o.tabChange = f; return () => {}; };
  base.env.observeVisible = (_el, f) => { o.visible = f; return { observe() {}, disconnect() { o.disconnects++; } }; };
  base.env.observeSize = (_el, f) => { o.sized = f; return { observe() {}, disconnect() { o.disconnects++; } }; };
  return { ...base, o };
}

describe("arte do topo da home — logo acendendo (2c v4)", () => {
  it("é decoração: canvas com aria-hidden, sem texto; quadro do painel antigo; no celular some (Arq 42: foco nos produtos)", () => {
    const html = renderToStaticMarkup(createElement(HeroLogoLight, { className: "x" }));
    expect(html).toMatch(/^<canvas aria-hidden="true"/);
    expect(html).not.toMatch(/>[^<]+</);
    expect(HERO_ART_ON_PHONE).toBe(false);
    expect(html).toContain("hidden aspect-[440/300] sm:block");
  });

  it("no celular a logo fica menor e a onda de impacto, menor e mais suave", () => {
    const panel = layoutFor(300), strip = layoutFor(100);
    expect(panel).toMatchObject({ w: 440, h: 300 });
    expect(strip.scale).toBeLessThan(panel.scale);
    expect(strip.ring).toBeLessThan(panel.ring);
    expect(strip.ringAlpha).toBeLessThan(panel.ringAlpha);
    expect(strip.scale * 98).toBeLessThanOrEqual(strip.h);   // a logo cabe na faixa
  });

  it("monta e anima: desenha o 1º quadro e agenda os próximos; ao desmontar, cancela", () => {
    const { env, counter, canvas } = fakeEnv({ reduce: false });
    const stop = mountLogoLight(canvas, env);
    expect(counter.strokes).toBeGreaterThan(0);
    expect(counter.rafs).toBe(1);
    expect(canvas.width).toBe(1120);                 // 560 px de largura na tela × dpr 2
    expect(canvas.height).toBe(Math.round(((560 * 300) / 440) * 2));   // sem altura do CSS: formato do painel (440×300)
    stop();
    expect(counter.cancels).toBe(1);
  });

  it("revisão do #211: fora da tela ou com a aba escondida o laço PARA (sem rAF) e volta sozinho; ao desmontar, desliga os observadores", () => {
    const { env, counter, canvas, o } = fakeEnvWithObservers();
    const stop = mountLogoLight(canvas, env);
    o.sized();                                            // a 1ª medida vem do ResizeObserver (sem desenho em dobro)
    expect(counter.rafs).toBe(1);
    o.visible(false);                                     // rolou para fora da tela
    expect(counter.cancels).toBe(1);
    const strokes = counter.strokes; o.frame?.(16);       // um quadro que já estava a caminho não agenda outro nem desenha
    expect(counter.rafs).toBe(1); expect(counter.strokes).toBe(strokes);
    o.visible(true);                                      // voltou: retoma
    expect(counter.rafs).toBe(2);
    o.hidden = true; o.tabChange();                       // aba escondida: para
    expect(counter.cancels).toBe(2);
    o.hidden = false; o.tabChange();                      // aba de volta: retoma
    expect(counter.rafs).toBe(3);
    stop();
    expect(o.disconnects).toBe(2);
  });

  it("respeita 'reduzir movimento': desenha a logo acesa parada e não agenda quadros", () => {
    const { env, counter, canvas, listeners } = fakeEnv({ reduce: true, dark: true });
    mountLogoLight(canvas, env);
    expect(counter.strokes).toBeGreaterThan(0);
    expect(counter.rafs).toBe(0);
    listeners["(prefers-reduced-motion: reduce)"]?.();   // a preferência continua ligada: segue parada
    expect(counter.rafs).toBe(0);
  });

  it("a luz sai do cruzamento nos dois sentidos e, completa, vira traço contínuo", () => {
    const L = PATH_LEN;
    const d = dashFromCenter(0.1, L)!;
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(L, 6);
    expect(d[0]).toBeCloseTo(0.1 * L); expect(d[2]).toBeCloseTo(0.2 * L);
    expect(dashFromCenter(0.25, L)).toBeNull();
  });

  it("desenha em qualquer instante do ciclo e nos dois temas sem erro", () => {
    const counter = { strokes: 0 };
    const { env } = fakeEnv({ reduce: false });
    const scratch = { path: {} as Path2D, glowA: env.createCanvas(140, 100), glowB: env.createCanvas(140, 100), ring: env.createCanvas(280, 200),
      dots: env.createCanvas(280, 200), spark: env.createCanvas(64, 64), blur: true } as Parameters<typeof drawLogoFrame>[4];
    for (const h of [300, 100]) for (const theme of ["dark", "light"] as const) for (let t = 0; t < 10; t += 0.37) drawLogoFrame(fakeCtx(counter), t, false, theme, scratch, layoutFor(h));
    expect(counter.strokes).toBeGreaterThan(0);
  });
});
