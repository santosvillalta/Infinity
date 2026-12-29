import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BRAND_COLORS, BRAND_PARTS } from "../brand-data";
import { HeroLogoLight, HERO_ART_ON_PHONE, PauseButton } from "../hero-logo/hero-logo-light";
import { drawLogoFrame, layoutFor, logoPose, mountLogoLight, projectLayer, PTS, STILL_POSE, type LogoEnv, type LogoPose } from "../hero-logo/logo-light";

type Stroke = { color: unknown; width: number; points: [number, number][] };
/** contexto 2D falso: aceita qualquer chamada e anota cada traço (cor, espessura e pontos) */
function fakeCtx(strokes: Stroke[], broken: () => boolean = () => false) {
  const store: Record<string, unknown> = {};
  let path: [number, number][] = [];
  return new Proxy(store, {
    get(o, k: string) {
      if (k in o) return o[k];
      if (k === "beginPath") return () => { path = []; };
      if (k === "moveTo" || k === "lineTo") return (x: number, y: number) => { path.push([x, y]); };
      if (k === "stroke") return () => { if (broken()) throw new Error("desenho quebrou"); strokes.push({ color: o.strokeStyle, width: o.lineWidth as number, points: path.slice() }); };
      if (k.startsWith("create")) return () => ({ addColorStop() {} });
      return () => {};
    },
    set(o, k: string, v) { o[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}
function fakeEnv(opts: { reduce?: boolean; dark?: boolean; semTamanho?: boolean; semCanvas?: boolean } = {}) {
  const strokes: Stroke[] = [];
  const o = { rafs: 0, cancels: 0, disconnects: 0, tabOff: 0, broken: false, frame: null as null | ((now: number) => void), hidden: false, now: 0,
    visible: (() => {}) as (v: boolean) => void, sized: () => {}, tabChange: () => {}, pointer: (() => {}) as (p: { x: number; y: number } | null) => void };
  const listeners: Record<string, () => void> = {};
  const canvas = { width: 0, height: 0, clientWidth: 560, clientHeight: 0, getContext: () => (opts.semCanvas ? null : fakeCtx(strokes, () => o.broken)) } as unknown as HTMLCanvasElement;
  const env: LogoEnv = {
    matchMedia: (q) => ({ matches: q.includes("reduced-motion") ? !!opts.reduce : q.includes("color-scheme") ? !!opts.dark : false,
      addEventListener: (_: "change", f: () => void) => { listeners[q] = f; }, removeEventListener: () => {} }),
    requestAnimationFrame: (f) => { o.frame = f; return ++o.rafs; }, cancelAnimationFrame: () => { o.cancels++; },
    now: () => o.now, dpr: () => 2, isHidden: () => o.hidden, onVisibility: (f) => { o.tabChange = f; return () => { o.tabOff++; }; },
    observeVisible: (_el, f) => { o.visible = f; return { observe() {}, disconnect() { o.disconnects++; } }; },
    observeSize: (_el, f) => { o.sized = f; return { observe() {}, disconnect() { o.disconnects++; } }; },
    onPointer: (_el, f) => { o.pointer = f; return () => { o.disconnects++; }; },
  };
  if (opts.semTamanho) delete env.observeSize;
  /** anda `seconds` em quadros de 50 ms */
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 20); i++) { o.now += 50; o.frame?.(o.now); } };
  return { env, o, canvas, strokes, listeners, run };
}
/** as quatro camadas do SVG oficial, ampliadas e centradas como o quadro faz */
const official = (lay = layoutFor(300)) => BRAND_PARTS.symbol.map((p) => {
  const [dx, dy] = (p.t ?? "0 0").split(" ").map(Number);
  return { width: (p.w ?? 12) * lay.scale, points: PTS.map(([x, y]) => [lay.cx + (x + dx) * lay.scale, lay.cy + (y + dy) * lay.scale]) };
});
const draw = (pose: LogoPose, theme: "dark" | "light" = "dark", h = 300) => { const s: Stroke[] = []; drawLogoFrame(fakeCtx(s), pose, theme, layoutFor(h)); return s; };

describe("arte do topo da home — três cores se encaixam (R-239)", () => {
  it("é decoração: canvas com aria-hidden, sem texto; quadro 440×300; no celular some (Arq 42); sem botão antes de haver movimento", () => {
    const html = renderToStaticMarkup(createElement(HeroLogoLight, { className: "x" }));
    expect(html).toContain('<canvas aria-hidden="true"');
    expect(html).not.toMatch(/>[^<]+</);
    expect(HERO_ART_ON_PHONE).toBe(false);
    expect(html).toContain("hidden aspect-[440/300] md:block");
    expect(html).not.toContain("<button");
  });

  it("o botão diz o que faz", () => {
    expect(renderToStaticMarkup(createElement(PauseButton, { paused: false, onToggle: () => {} }))).toContain('aria-label="Pausar animação"');
    expect(renderToStaticMarkup(createElement(PauseButton, { paused: true, onToggle: () => {} }))).toContain('aria-label="Retomar animação"');
  });

  it("montada, a logo é a oficial: mesmo desenho, mesmas espessuras e mesmas cores, nos dois temas", () => {
    for (const theme of ["dark", "light"] as const) {
      const strokes = draw(STILL_POSE, theme);
      expect(strokes.map((s) => s.color)).toEqual([BRAND_COLORS.r, BRAND_COLORS.g, BRAND_COLORS.b, theme === "dark" ? "#eef0f4" : "#0b1220"]);
      official().forEach((o, i) => {
        expect(strokes[i].width).toBeCloseTo(o.width, 6);
        strokes[i].points.forEach(([x, y], n) => { expect(x).toBeCloseTo(o.points[n][0], 6); expect(y).toBeCloseTo(o.points[n][1], 6); });
      });
    }
  });

  it("o ∞ está sempre inteiro na tela, com folga para o brilho, em qualquer instante", () => {
    const tilts = [{ yaw: 0, pitch: 0 }, { yaw: 0.28, pitch: 0.2 }, { yaw: -0.28, pitch: -0.2 }, { yaw: 0.28, pitch: -0.2 }, { yaw: -0.28, pitch: 0.2 }];
    // o mouse pode já estar em cima enquanto as cores chegam. A folga no quadro grande é o alcance do brilho (senão ele acaba em linha reta)
    for (const h of [300, 100]) for (const tilt of tilts) for (let t = 0; t < 14; t += 0.1) {
      const lay = layoutFor(h), pose = logoPose(t);
      for (let i = 0; i < 4; i++) {
        const { points, depth } = projectLayer(i, pose.open, tilt, lay), half = ((BRAND_PARTS.symbol[i].w ?? 12) * lay.scale * depth) / 2;
        expect(points).toHaveLength(PTS.length);
        const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
        const gap = h === 300 ? 14 : 0;
        expect(Math.min(Math.min(...xs) - half, lay.w - Math.max(...xs) - half, Math.min(...ys) - half, lay.h - Math.max(...ys) - half)).toBeGreaterThanOrEqual(gap);
      }
    }
    expect(draw(logoPose(0))).toHaveLength(4);
  });

  it("chega separada, encaixa, e depois só se abre um pouco e volta", () => {
    expect(logoPose(0).open).toBe(1);
    expect(logoPose(2.8).open).toBeCloseTo(0, 6);
    expect(logoPose(5).open).toBe(0);
    let max = 0; for (let t = 3; t < 100; t += 0.05) max = Math.max(max, logoPose(t).open);
    expect(max).toBeGreaterThan(0.45); expect(max).toBeLessThanOrEqual(0.5);
    expect(logoPose(3 + 7).open).toBeGreaterThan(0.45);       // meio da abertura
    expect(logoPose(3 + 8.6).open).toBe(0);                   // já voltou
    for (let t = 3; t < 40; t += 0.05) if (logoPose(t).shine >= 0) expect(logoPose(t).open).toBeLessThan(0.02);
  });

  it("o reflexo é pintado só em cima da logo (um traço a mais por faixa)", () => {
    expect(draw({ open: 0, flash: 0, shine: 0.5 })).toHaveLength(8);
  });

  it("no celular a logo fica menor", () => {
    expect(layoutFor(100).scale).toBeLessThan(layoutFor(300).scale);
    expect(layoutFor(100).scale * 98).toBeLessThanOrEqual(100);
  });

  it("monta e anima: desenha o 1º quadro, ajusta a resolução e desliga tudo ao desmontar", () => {
    const { env, o, canvas, strokes } = fakeEnv();
    const stop = mountLogoLight(canvas, env);
    o.sized();
    expect(strokes).toHaveLength(4);
    expect(o.rafs).toBe(1);
    expect(canvas.width).toBe(1120);                          // 560 px de largura na tela × dpr 2
    expect(canvas.height).toBe(Math.round(((560 * 300) / 440) * 2));
    stop();
    expect(o.cancels).toBe(1);
    expect(o.disconnects).toBe(3);                            // tela, tamanho e mouse
    expect(o.tabOff).toBe(1);                                 // e o ouvinte da aba escondida
  });

  it("em repouso não redesenha; quando as cores se abrem, volta a desenhar", () => {
    const { env, o, canvas, strokes, run } = fakeEnv();
    mountLogoLight(canvas, env); o.sized();
    run(5);                                                   // encaixou, passou o brilho e o primeiro reflexo
    const before = strokes.length;
    run(2);                                                   // parada
    expect(strokes.length).toBe(before);
    run(2.5);                                                 // abre
    expect(strokes.length).toBeGreaterThan(before);
  });

  it("o mouse inclina de leve e, ao sair, a logo volta para a posição oficial", () => {
    const { env, o, canvas, strokes, run } = fakeEnv();
    mountLogoLight(canvas, env); o.sized(); run(6);
    o.pointer({ x: 1, y: 0 }); run(1);
    const leaning = strokes.at(-1)!.points[20][0];
    expect(leaning).not.toBeCloseTo(official()[3].points[20][0], 1);
    o.pointer(null); run(5);                                  // t = 12: logo em repouso
    expect(strokes.at(-1)!.points[20][0]).not.toBeCloseTo(leaning, 1);
    expect(strokes.at(-1)!.points[20][0]).toBeCloseTo(official()[3].points[20][0], 1);
  });

  it("fora da tela ou com a aba escondida o laço PARA (sem rAF) e volta sozinho", () => {
    const { env, o, canvas, strokes } = fakeEnv();
    const stop = mountLogoLight(canvas, env);
    o.sized();
    o.visible(false);
    expect(o.cancels).toBe(1);
    const n = strokes.length; o.frame?.(16);                  // quadro que já estava a caminho: não desenha nem agenda
    expect(o.rafs).toBe(1); expect(strokes.length).toBe(n);
    o.visible(true);
    expect(o.rafs).toBe(2);
    o.hidden = true; o.tabChange();
    expect(o.cancels).toBe(2);
    o.hidden = false; o.tabChange();
    expect(o.rafs).toBe(3);
    stop();
  });

  it("pausa: mostra a logo montada e parada, sem quadros; retomar continua de onde estava", () => {
    const { env, o, canvas, strokes, run } = fakeEnv();
    const stop = mountLogoLight(canvas, env); o.sized();
    run(1);                                                   // no meio do encaixe
    stop.setPaused(true);
    expect(o.cancels).toBe(1);
    official().forEach((layer, i) => expect(strokes.at(i - 4)!.points[20][0]).toBeCloseTo(layer.points[20][0], 6));
    const n = strokes.length; run(3);
    expect(strokes.length).toBe(n);
    stop.setPaused(false);
    expect(o.rafs).toBeGreaterThan(1);
    expect(strokes.at(-4)!.points[20][0]).not.toBeCloseTo(official()[0].points[20][0], 1);   // volta ao ponto do encaixe
    stop();
  });

  it("respeita 'reduzir movimento': logo montada, parada, sem agendar quadros", () => {
    const { env, o, canvas, strokes, listeners } = fakeEnv({ reduce: true, dark: true });
    mountLogoLight(canvas, env); o.sized();
    expect(strokes).toHaveLength(4);
    expect(strokes[0].points[20][0]).toBeCloseTo(official()[0].points[20][0], 6);
    expect(o.rafs).toBe(0);
    listeners["(prefers-reduced-motion: reduce)"]?.();
    expect(o.rafs).toBe(0);
  });

  it("erro no 1º quadro: não estoura, avisa uma vez e desliga tudo (R-239b)", () => {
    const { env, o, canvas } = fakeEnv(); let avisos = 0; o.broken = true;
    mountLogoLight(canvas, env, () => { avisos++; });
    expect(() => o.sized()).not.toThrow();
    expect(avisos).toBe(1);
    expect(o.cancels).toBe(1);
    expect(o.disconnects).toBe(3); expect(o.tabOff).toBe(1);
  });

  it("erro no meio da animação: para de tentar, sem repetir o erro a cada quadro (R-239b)", () => {
    const { env, o, canvas, strokes, listeners, run } = fakeEnv(); let avisos = 0;
    const stop = mountLogoLight(canvas, env, () => { avisos++; });
    o.sized(); run(1);
    o.broken = true;
    expect(() => run(1)).not.toThrow();
    expect(avisos).toBe(1);
    const rafs = o.rafs, n = strokes.length;
    o.broken = false;                                         // mesmo que o navegador volte, não religa
    run(1); o.sized(); o.visible(true); o.tabChange(); listeners["(prefers-color-scheme: dark)"]?.(); stop.setPaused(true); stop.setPaused(false);
    expect(o.rafs).toBe(rafs); expect(strokes.length).toBe(n); expect(avisos).toBe(1);
    stop();                                                   // desmontar depois não desliga duas vezes
    expect(o.disconnects).toBe(3); expect(o.tabOff).toBe(1);
  });

  it("navegador sem canvas 2D, ou erro sem o aviso de tamanho: também avisa e não agenda quadros (R-239b)", () => {
    for (const opts of [{ semCanvas: true }, { semTamanho: true }]) {
      const { env, o, canvas } = fakeEnv(opts); let avisos = 0; o.broken = true;
      expect(() => mountLogoLight(canvas, env, () => { avisos++; })).not.toThrow();
      expect(avisos).toBe(1); expect(o.rafs).toBe(0);
    }
  });
});
