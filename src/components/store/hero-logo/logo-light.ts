/**
 * Animação do topo da home ("2c v4", aprovada pelo dono em 01/11/2026 — protótipo em coordenacao/capturas-arq24).
 * O ∞ da marca, na proporção exata do SVG oficial (`BRAND_PARTS.symbol`), começa apagado; a luz nasce no cruzamento,
 * espalha-se pelas faixas com brilho difuso e solta uma onda de luz em volta (vermelho → roxo → azul); acesa, um brilho
 * corre pela borda de cada cor. Só decoração: nada da página depende dela.
 *
 * Canvas 2D puro, sem dependência. Pausa fora da tela e com a aba escondida; com "reduzir movimento" desenha a logo
 * acesa parada e não agenda quadros. Telas pequenas/toque: ~30 quadros por segundo. O ambiente do navegador é injetável
 * (`LogoEnv`) para testar sem DOM.
 */
import { BRAND_COLORS, BRAND_PARTS } from "../brand-data";

type RGB = readonly [number, number, number];
export type LogoTheme = "dark" | "light";

const TAU = Math.PI * 2, CYCLE = 10;
/** Quadro lógico: 440 de largura; a altura vem do formato do canvas na página. Quadro do antigo painel de LED (440×300,
 *  computador/tablet) ou faixa baixa e discreta (celular): logo menor, onda de impacto menor e mais suave. */
export type LogoLayout = { w: number; h: number; cx: number; cy: number; scale: number; ring: number; ringAlpha: number; ambient: number };
export const LOGO_W = 440, PANEL_H = 300;
export function layoutFor(h: number): LogoLayout {
  h = Math.max(60, Math.round(h));
  if (h >= 200) return { w: LOGO_W, h, cx: 220, cy: h / 2, scale: 1.3, ring: 0.8, ringAlpha: 1, ambient: 1 };
  return { w: LOGO_W, h, cx: 220, cy: h / 2, scale: Math.min(0.8, (h - 30) / 98), ring: 0.42, ringAlpha: 0.5, ambient: 0.6 };
}
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hex = (h: string): RGB => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (c: RGB, k: number, to = 255): RGB => [lerp(c[0], to, k) | 0, lerp(c[1], to, k) | 0, lerp(c[2], to, k) | 0];
const BR: RGB[] = [hex(BRAND_COLORS.r), hex(BRAND_COLORS.g), hex(BRAND_COLORS.b)];
/** cor cíclica da marca: vermelho → verde → azul → vermelho (f negativo anda para trás: vermelho → roxo → azul) */
function cyc(f: number): RGB {
  f = ((f % 1) + 1) % 1; const s = [BR[0], BR[1], BR[2], BR[0]], i = Math.floor(f * 3), k = f * 3 - i;
  return [lerp(s[i][0], s[i + 1][0], k) | 0, lerp(s[i][1], s[i + 1][1], k) | 0, lerp(s[i][2], s[i + 1][2], k) | 0];
}

/* ---------- geometria da logo (fonte única: o SVG oficial) ---------- */
type Layer = { dx: number; dy: number; w: number; color: RGB | null };   // color null = miolo (tinta do tema)
const LAYERS: Layer[] = BRAND_PARTS.symbol.map((p) => {
  const [dx, dy] = (p.t ?? "0 0").split(" ").map(Number);
  return { dx, dy, w: p.w ?? 12, color: p.c === "r" || p.c === "g" || p.c === "b" ? hex(BRAND_COLORS[p.c]) : null };
});
const SYMBOL_D = BRAND_PARTS.symbol[0].d;
/** comprimento do caminho (M + curvas C), por amostragem */
export const PATH_LEN = (() => {
  const n = (SYMBOL_D.match(/-?\d*\.?\d+/g) ?? []).map(Number); let len = 0, x = n[0], y = n[1];
  for (let i = 2; i + 5 < n.length; i += 6) {
    const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6); let px = x, py = y;
    for (let k = 1; k <= 48; k++) { const t = k / 48, u = 1 - t;
      const qx = u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, qy = u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
      len += Math.hypot(qx - px, qy - py); px = qx; py = qy; }
    x = x3; y = y3;
  }
  return len;
})();
/** traço que acende o ∞ a partir do cruzamento, nos dois sentidos (r: 0..0,25 do comprimento; o caminho começa e termina no cruzamento) */
export function dashFromCenter(r: number, L: number): number[] | null {
  if (r >= 0.25) return null; r = Math.max(r, 0.0001); const gap = (0.5 - 2 * r) * L;
  return [r * L, gap, 2 * r * L, gap, r * L, 0];
}

const PALETTE = {
  dark: { core: [238, 240, 244] as RGB, offCore: "#2b2d33", off: (c: RGB) => mix(c, 0.86, 22), ambient: 0.16 },
  light: { core: hex("#0b1220"), offCore: "#d9dce2", off: (c: RGB) => mix(c, 0.82), ambient: 0.09 },
};

/* ---------- ambiente (injetável nos testes) ---------- */
type MQ = { matches: boolean; addEventListener?: (e: "change", f: () => void) => void; removeEventListener?: (e: "change", f: () => void) => void };
type Obs = { observe(el: unknown): void; disconnect(): void };
export type LogoEnv = {
  matchMedia(q: string): MQ;
  requestAnimationFrame(f: (now: number) => void): number;
  cancelAnimationFrame(id: number): void;
  now(): number;
  dpr(): number;
  isHidden(): boolean;
  onVisibility(f: () => void): () => void;
  createCanvas(w: number, h: number): HTMLCanvasElement;
  makePath(d: string): Path2D;
  observeVisible?(el: Element, f: (visible: boolean) => void): Obs;
  observeSize?(el: Element, f: () => void): Obs;
};
export function browserEnv(): LogoEnv {
  return {
    matchMedia: (q) => window.matchMedia(q), requestAnimationFrame: (f) => window.requestAnimationFrame(f), cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
    now: () => performance.now(), dpr: () => window.devicePixelRatio || 1, isHidden: () => document.hidden,
    onVisibility: (f) => { document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); },
    createCanvas: (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; },
    makePath: (d) => new Path2D(d),
    observeVisible: (el, f) => { const o = new IntersectionObserver(([e]) => f(e.isIntersecting), { threshold: 0.05 }); o.observe(el); return o; },
    observeSize: (el, f) => { const o = new ResizeObserver(() => f()); o.observe(el); return o; },
  };
}

/* ---------- desenho de um quadro ---------- */
type Scratch = { path: Path2D; glowA: HTMLCanvasElement; glowB: HTMLCanvasElement; ring: HTMLCanvasElement; dots: HTMLCanvasElement; spark: HTMLCanvasElement; blur: boolean };
function makeScratch(env: LogoEnv, lay: LogoLayout): Scratch {
  const hw = lay.w / 2, hh = Math.ceil(lay.h / 2);
  const dots = env.createCanvas(hw, hh), dx = dots.getContext("2d")!;              // textura de pontinhos (meio-tom), como no Gemini
  dx.fillStyle = "rgba(255,255,255,.42)"; dx.fillRect(0, 0, hw, hh); dx.fillStyle = "#fff";
  for (let y = 1.5; y < hh; y += 3.5) for (let x = ((y / 3.5) % 2) * 1.75 + 1.5; x < hw; x += 3.5) { dx.beginPath(); dx.arc(x, y, 0.9, 0, TAU); dx.fill(); }
  const spark = env.createCanvas(64, 64), sx = spark.getContext("2d")!, g = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,120,160,.9)"); g.addColorStop(0.2, "rgba(255,120,160,.5)"); g.addColorStop(1, "rgba(255,120,160,0)"); sx.fillStyle = g; sx.fillRect(0, 0, 64, 64);
  const qw = lay.w / 4, qh = Math.ceil(lay.h / 4), glowA = env.createCanvas(qw, qh);
  return { path: env.makePath(SYMBOL_D), glowA, glowB: env.createCanvas(qw, qh), ring: env.createCanvas(hw, hh), dots, spark,
    blur: typeof glowA.getContext("2d")?.filter === "string" };
}

/** Desenha o quadro do instante t (segundos). `still` = logo acesa parada (reduzir movimento). Coordenadas lógicas `lay.w`×`lay.h`. */
export function drawLogoFrame(ctx: CanvasRenderingContext2D, t: number, still: boolean, theme: LogoTheme, s: Scratch, lay: LogoLayout = layoutFor(PANEL_H)) {
  const { cx: CX, cy: CY, scale: SCALE } = lay;
  const P = PALETTE[theme], L = PATH_LEN + 2, path = s.path, tc = still ? 6 : t % CYCLE;
  const r = still ? 0.25 : 0.25 * ease(clamp((tc - 0.8) / 1.9));          // frente da luz nas faixas coloridas
  const rw = still ? 0.25 : 0.25 * ease(clamp((tc - 2.3) / 1.1));         // o miolo vem logo atrás
  const fade = still ? 1 : 1 - smooth(8.0, 9.0, tc), on = still ? 1 : smooth(0.6, 0.9, tc);
  const glowAmt = still ? 0.55 : fade * (0.55 + 0.4 * smooth(0.8, 1.6, tc) * (1 - smooth(2.8, 4.2, tc)));
  const W = lay.w, H = lay.h;
  const colorOf = (l: Layer) => l.color ?? P.core;
  const paint = (c: CanvasRenderingContext2D, lead = 0, extra = 0) => {
    c.save(); c.lineCap = "round"; c.lineJoin = "round";
    LAYERS.forEach((l) => { const rr = l.color ? r : rw; if (rr <= 0) return; const dash = dashFromCenter(rr + lead, L);
      c.save(); c.translate(l.dx, l.dy); c.strokeStyle = `rgb(${colorOf(l)})`; c.lineWidth = l.w + extra; if (dash) c.setLineDash(dash); c.stroke(path); c.restore(); });
    c.restore();
  };
  // 1) brilho ambiente atrás da logo (assenta num azul suave)
  const amb = (still ? 1 : smooth(1.5, 3.5, tc)) * fade;
  if (amb > 0.01) {                       // elipse que cabe inteira no quadro (sem quina visível nas bordas do canvas)
    const ar = Math.min(H / 2 - 4, W / 2 / 1.4 - 4), sy = lay.h >= 200 ? 1 : 0.9;
    ctx.save(); ctx.translate(CX, CY); ctx.scale(1.4, sy); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ar), a0 = P.ambient * lay.ambient * amb;
    g.addColorStop(0, `rgba(45,107,255,${a0})`); g.addColorStop(0.55, `rgba(110,70,220,${a0 * 0.45})`); g.addColorStop(1, "rgba(45,107,255,0)");
    ctx.fillStyle = g; ctx.fillRect(-ar, -ar, ar * 2, ar * 2); ctx.restore(); }
  // 2) onda de impacto em volta: nasce no centro, se expande vermelho → roxo → azul, com pontinhos, e se dissipa
  if (!still) for (const [t0, dur, maxR, k] of [[0.7, 2.6, 290, 1], [1.3, 2.4, 230, 0.6]]) {
    const tau = (tc - t0) / dur; if (tau <= 0 || tau >= 1) continue;
    const R = 18 * lay.ring + easeOut(tau) * maxR * lay.ring, a = Math.pow(1 - tau, 1.6) * k * fade * lay.ringAlpha, col = cyc(tau < 0.5 ? lerp(0, -0.17, tau * 2) : lerp(-0.17, -0.33, tau * 2 - 1));
    const rx = s.ring.getContext("2d")!; rx.setTransform(1, 0, 0, 1, 0, 0); rx.globalCompositeOperation = "source-over"; rx.clearRect(0, 0, s.ring.width, s.ring.height);
    rx.setTransform(0.5, 0, 0, 0.5 * 0.62, 0, 0); rx.translate(CX, CY / 0.62);          // anel achatado, acompanha o formato largo da logo
    const g = rx.createRadialGradient(0, 0, R * 0.35, 0, 0, R); g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(0.72, `rgba(${col},${0.55 * a})`); g.addColorStop(1, `rgba(${col},0)`);
    rx.fillStyle = g; rx.beginPath(); rx.arc(0, 0, R, 0, TAU); rx.fill();
    rx.setTransform(1, 0, 0, 1, 0, 0); rx.globalCompositeOperation = "destination-in"; rx.drawImage(s.dots, 0, 0);
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.drawImage(s.ring, 0, 0, W, H); ctx.restore();
  }
  // 3) logo apagada (plana)
  ctx.save(); ctx.translate(CX, CY); ctx.scale(SCALE, SCALE); ctx.lineCap = "round"; ctx.lineJoin = "round";
  LAYERS.forEach((l) => { ctx.save(); ctx.translate(l.dx, l.dy); ctx.strokeStyle = l.color ? `rgb(${P.off(l.color)})` : P.offCore; ctx.lineWidth = l.w; ctx.stroke(path); ctx.restore(); });
  ctx.restore();
  if (r <= 0 && !still) {                 // faísca no cruzamento antes de a luz sair
    const sp = smooth(0.4, 0.8, tc) * fade; if (sp > 0.01) { ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = sp; const z = 50 * SCALE; ctx.drawImage(s.spark, CX - z / 2, CY - z / 2, z, z); ctx.restore(); }
    return;
  }
  // 4) brilho difuso das faixas: desenhado num canvas de 1/4 e ampliado (com desfoque nativo quando houver); vai um pouco à frente da cor
  for (const [cv, blur, lead, extra, alpha] of [[s.glowB, 5, 0.04, 14, 0.75], [s.glowA, 2, 0.02, 6, 0.6]] as const) {
    const k = 1 / 4, gx = cv.getContext("2d")!; gx.setTransform(1, 0, 0, 1, 0, 0); gx.filter = "none"; gx.clearRect(0, 0, cv.width, cv.height);
    if (s.blur) gx.filter = `blur(${blur}px)`;
    gx.setTransform(k * SCALE, 0, 0, k * SCALE, CX * k, CY * k); paint(gx, lead, s.blur ? extra * 0.5 : extra);
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = alpha * glowAmt * on; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.drawImage(cv, 0, 0, W, H); ctx.restore();
  }
  // 5) as faixas acesas; depois de acesa, um brilho corre pela borda de cada cor
  ctx.save(); ctx.translate(CX, CY); ctx.scale(SCALE, SCALE);
  const wave = still ? 0 : smooth(3.9, 4.8, tc) * fade;
  if (wave <= 0.01) { ctx.globalAlpha = fade; paint(ctx); }
  else {
    /* cada faixa recebe o brilho logo depois de ser pintada; as faixas de cima e o miolo, pintados em seguida,
       cobrem o meio — o brilho fica só na beira visível de cada cor */
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    LAYERS.forEach((l, i) => {
      ctx.save(); ctx.translate(l.dx, l.dy); ctx.globalAlpha = fade; ctx.strokeStyle = `rgb(${colorOf(l)})`; ctx.lineWidth = l.w; ctx.stroke(path);
      if (l.color) {
        const ph = (t * 0.16 + i * 0.11) % 1;
        ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = `rgb(${mix(l.color, 0.55)})`; ctx.lineCap = "butt";
        for (let k = 1; k <= 12; k++) {                // 12 passadas somadas = faixa de brilho com bordas suaves
          const len = 0.015 * k * L; ctx.globalAlpha = 0.065 * wave; ctx.setLineDash([len, L - len]); ctx.lineDashOffset = -(ph * L - len / 2); ctx.stroke(path);
        }
      }
      ctx.restore();
    });
  }
  if (r < 0.25) { ctx.globalCompositeOperation = "lighter"; for (const [lead, a] of [[0.012, 0.22], [0.024, 0.08]]) { ctx.globalAlpha = a * fade; paint(ctx, lead); } }
  ctx.restore();
  if (H < 200) {                          // faixa do celular: o brilho some suave nas bordas (sem quina)
    ctx.save(); ctx.globalCompositeOperation = "destination-in";
    const gv = ctx.createLinearGradient(0, 0, 0, H); gv.addColorStop(0, "rgba(0,0,0,0)"); gv.addColorStop(0.14, "#000"); gv.addColorStop(0.86, "#000"); gv.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gv; ctx.fillRect(0, 0, W, H);
    const gh = ctx.createLinearGradient(0, 0, W, 0); gh.addColorStop(0, "rgba(0,0,0,0)"); gh.addColorStop(0.12, "#000"); gh.addColorStop(0.88, "#000"); gh.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gh; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
}

/* ---------- motor: tamanho, tema, pausa, movimento reduzido ---------- */
/** Liga a animação num canvas. Devolve a função que desliga tudo (observadores, quadros e ouvintes). */
export function mountLogoLight(canvas: HTMLCanvasElement, env: LogoEnv = browserEnv()): () => void {
  const ctx = canvas.getContext("2d"); if (!ctx) return () => {};
  let lay = layoutFor(PANEL_H), s = makeScratch(env, lay);
  const mqReduce = env.matchMedia("(prefers-reduced-motion: reduce)"), mqDark = env.matchMedia("(prefers-color-scheme: dark)");
  const mqSlow = env.matchMedia("(max-width: 1023px), (pointer: coarse)");
  let t = 0, last = env.now(), raf = 0, visible = true, stopped = false;
  const theme = (): LogoTheme => (mqDark.matches ? "dark" : "light");
  const render = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    const k = canvas.width / LOGO_W; ctx.setTransform(k, 0, 0, k, 0, 0);
    drawLogoFrame(ctx, t, mqReduce.matches, theme(), s, lay);
  };
  /** o formato do quadro vem do CSS (painel 440×300 ou faixa baixa no celular); a altura lógica acompanha */
  const resize = () => {
    const dpr = Math.min(mqSlow.matches ? 1.5 : 2, env.dpr()), w = canvas.clientWidth || LOGO_W, h = canvas.clientHeight || (w * PANEL_H) / LOGO_W;
    const next = layoutFor((LOGO_W * h) / w);
    if (next.h !== lay.h) { lay = next; s = makeScratch(env, lay); }
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); render();
  };
  /** só anima com a aba à mostra, o canvas na tela e sem "reduzir movimento"; fora disso o laço PARA de verdade (sem rAF agendado) */
  const canRun = () => !stopped && !mqReduce.matches && visible && !env.isHidden();
  const halt = () => { if (raf) env.cancelAnimationFrame(raf); raf = 0; };
  const loop = (now: number) => {
    if (!canRun()) { raf = 0; return; }
    raf = env.requestAnimationFrame(loop);
    if (mqSlow.matches && now - last < 30) return;                 // telas pequenas/toque: ~30 quadros por segundo
    const dt = clamp((now - last) / 1000, 0, 0.1); last = now;       // nunca anda para trás nem salta
    t += dt; render();
  };
  const start = () => { if (!raf && canRun()) { last = env.now(); raf = env.requestAnimationFrame(loop); } };
  const sync = () => (canRun() ? start() : halt());
  const onReduce = () => { render(); sync(); };
  const onTheme = () => render();
  // DPR muda com zoom ou troca de monitor sem mudar a largura: refaz a resolução
  let mqDpr = env.matchMedia(`(resolution: ${env.dpr()}dppx)`);
  const onDpr = () => { mqDpr.removeEventListener?.("change", onDpr); mqDpr = env.matchMedia(`(resolution: ${env.dpr()}dppx)`); mqDpr.addEventListener?.("change", onDpr); resize(); };
  mqReduce.addEventListener?.("change", onReduce); mqDark.addEventListener?.("change", onTheme); mqDpr.addEventListener?.("change", onDpr);
  const offVis = env.onVisibility(sync);
  const vis = env.observeVisible?.(canvas, (v) => { visible = v; sync(); });
  const size = env.observeSize?.(canvas, resize);                    // o ResizeObserver já mede e desenha na 1ª observação
  if (!size) resize();
  start();
  return () => {
    stopped = true; halt();
    mqReduce.removeEventListener?.("change", onReduce); mqDark.removeEventListener?.("change", onTheme); mqDpr.removeEventListener?.("change", onDpr);
    offVis(); vis?.disconnect(); size?.disconnect();
  };
}
