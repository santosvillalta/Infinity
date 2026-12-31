/**
 * Animação do topo da home — "três cores se encaixam" (R-239, ideia 3, escolhida pelo dono em 28/12/2026).
 * O vermelho, o verde e o azul chegam separados, em profundidade, e se encaixam formando o ∞ da marca, na proporção exata do SVG
 * oficial (`BRAND_PARTS.symbol`). Depois ele NÃO apaga: de tempos em tempos as cores se abrem um pouco e voltam ao lugar, e um
 * reflexo passa de leve. Regra do dono: o símbolo do infinito fica sempre na tela. Só decoração: nada da página depende dela.
 *
 * Canvas 2D puro, sem dependência. Pausa fora da tela, com a aba escondida e pelo botão; com "reduzir movimento" desenha a logo
 * montada e parada e não agenda quadros; com a logo em repouso não redesenha. Telas pequenas/toque: ~30 quadros por segundo.
 * O ambiente do navegador é injetável (`LogoEnv`) para testar sem DOM.
 */
import { brandColors, brandTones, rgbTriplet } from "@config/brand-visual";
import { BRAND_COLORS, BRAND_PARTS } from "../brand-data";

export type LogoTheme = "dark" | "light";

/** Quadro lógico: 440 de largura; a altura vem do formato do canvas na página. Quadro 440×300 (computador/tablet) ou faixa
 *  baixa e discreta (celular): logo menor e brilho de fundo mais suave. */
export type LogoLayout = { w: number; h: number; cx: number; cy: number; scale: number; ambient: number };
export const LOGO_W = 440, PANEL_H = 300;
export function layoutFor(h: number): LogoLayout {
  h = Math.max(60, Math.round(h));
  if (h >= 200) return { w: LOGO_W, h, cx: 220, cy: h / 2, scale: 1.5, ambient: 1 };
  return { w: LOGO_W, h, cx: 220, cy: h / 2, scale: Math.min(0.8, (h - 30) / 98), ambient: 0.6 };
}
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/* ---------- geometria da logo (fonte única: o SVG oficial) ---------- */
type Layer = { dx: number; dy: number; w: number; color: string | null };   // color null = miolo (tinta do tema)
export const LAYERS: Layer[] = BRAND_PARTS.symbol.map((p) => {
  const [dx, dy] = (p.t ?? "0 0").split(" ").map(Number);
  return { dx, dy, w: p.w ?? 12, color: p.c === "r" || p.c === "g" || p.c === "b" ? BRAND_COLORS[p.c] : null };
});
/** o caminho oficial (M + curvas C) em pontos; o mesmo traçado para as quatro camadas */
export const PTS: ReadonlyArray<readonly [number, number]> = (() => {
  const n = (BRAND_PARTS.symbol[0].d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  let x = n[0], y = n[1]; const out: [number, number][] = [[x, y]];
  for (let i = 2; i + 5 < n.length; i += 6) {
    const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
    for (let k = 1; k <= 40; k++) { const t = k / 40, u = 1 - t;
      out.push([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]); }
    x = x3; y = y3;
  }
  return out;
})();

/* ---------- o movimento ---------- */
/** quando a logo se encaixa (s); depois o ciclo se repete a cada `CYCLE` segundos */
const JOIN_AT = 2.8, CYCLE_FROM = 3, CYCLE = 9, OPEN_FROM = 5.6, OPEN_TO = 8.4, SHINE_EVERY = 4.5, SHINE_FOR = 1.4;
/** `open`: 1 = cores separadas, 0 = logo montada. `flash`: brilho do encaixe. `shine`: posição do reflexo (0..1) ou -1. */
export type LogoPose = { open: number; flash: number; shine: number };
export const STILL_POSE: LogoPose = { open: 0, flash: 0, shine: -1 };
export function logoPose(t: number): LogoPose {
  const intro = 1 - ease(clamp((t - 0.4) / (JOIN_AT - 0.4)));
  const u = t > CYCLE_FROM ? (t - CYCLE_FROM) % CYCLE : 0;
  const breathe = u > OPEN_FROM && u < OPEN_TO ? Math.sin(((u - OPEN_FROM) / (OPEN_TO - OPEN_FROM)) * Math.PI) * 0.5 : 0;
  const open = Math.max(intro, breathe);
  const s = t > CYCLE_FROM ? ((t - CYCLE_FROM) % SHINE_EVERY) / SHINE_FOR : 1;
  return { open, flash: smooth(2.5, 2.85, t) * (1 - smooth(2.85, 4, t)), shine: open < 0.02 && s < 1 ? s : -1 };
}

/** profundidade e altura de cada camada quando aberta (vermelho no fundo, miolo na frente: a ordem de pintura da marca) */
const DEPTH = [95, 30, -35, -100], LIFT = [-34, 12, 34, -4], FOCAL = 520;
/** inclinação pedida pelo mouse (radianos); zero = de frente */
export type LogoTilt = { yaw: number; pitch: number };

/** Os pontos de uma camada já projetados no quadro lógico, e a escala de profundidade dela. Com tudo zerado, é o SVG oficial
 *  ampliado por `lay.scale`: mesmo desenho. */
export function projectLayer(i: number, open: number, tilt: LogoTilt, lay: LogoLayout): { points: [number, number][]; depth: number } {
  const l = LAYERS[i], k = lay.h >= 200 ? 1 : 0.35;                 // faixa baixa: abre bem menos, para caber
  const o = open * k, lean = tilt.yaw * (1 - o);                 // o mouse só inclina o tanto que a logo já estiver montada
  const yaw = o * 1.05 + lean, pitch = o * 0.42 - tilt.pitch * (1 - o), z = DEPTH[i] * (o + Math.abs(lean) * 0.35);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // aberta ou inclinada, a figura cresce: a "câmera" recua e sobe o bastante para sobrar folga para o brilho. Montada e de frente, nada muda
  const fit = (1 - 0.22 * o) * (1 - 0.18 * Math.abs(lean)), up = 18 * lay.scale * o;
  const points = PTS.map(([px, py]): [number, number] => {
    const X = (px + l.dx) * lay.scale, Y = (py + l.dy + LIFT[i] * o) * lay.scale;
    const x1 = X * cy + z * sy, z1 = -X * sy + z * cy, y1 = Y * cp - z1 * sp, z2 = Y * sp + z1 * cp;
    const f = FOCAL / (FOCAL + z2);
    return [lay.cx + x1 * f * fit, lay.cy + (y1 * f - up) * fit];
  });
  return { points, depth: (FOCAL / (FOCAL + z)) * fit };
}

/** o azul da marca em "r,g,b" (brilho de fundo) */
const BLUE = rgbTriplet(brandColors.b);
const PALETTE = {
  dark: { core: "#eef0f4", coreGlow: "#ffffff", ambient: 0.2 },
  light: { core: brandTones.light.ink.toLowerCase(), coreGlow: brandColors.b.toLowerCase(), ambient: 0.1 },
};

/** Desenha um quadro. `px` = pixels do canvas por unidade lógica (a sombra do canvas não acompanha a transformação). */
export function drawLogoFrame(ctx: CanvasRenderingContext2D, pose: LogoPose, theme: LogoTheme, lay: LogoLayout = layoutFor(PANEL_H), tilt: LogoTilt = { yaw: 0, pitch: 0 }, px = 1) {
  const P = PALETTE[theme], { cx, cy, w, h } = lay;
  // brilho de fundo: elipse que cabe inteira no quadro (sem quina nas bordas do canvas)
  const ar = Math.min(h / 2 - 4, w / 2 / 1.4 - 4), a0 = P.ambient * lay.ambient * (0.6 + 0.4 * (1 - pose.open) + pose.flash);
  ctx.save(); ctx.translate(cx, cy); ctx.scale(1.4, h >= 200 ? 1 : 0.9);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ar);
  g.addColorStop(0, `rgba(${BLUE},${a0})`); g.addColorStop(0.6, `rgba(110,70,220,${a0 * 0.4})`); g.addColorStop(1, `rgba(${BLUE},0)`);
  ctx.fillStyle = g; ctx.fillRect(-ar, -ar, ar * 2, ar * 2); ctx.restore();

  const shine = pose.shine < 0 ? null : (() => {
    const x = cx - 220 + 20 + pose.shine * 400, s = ctx.createLinearGradient(x - 50, 0, x + 50, 40);
    s.addColorStop(0, "rgba(255,255,255,0)"); s.addColorStop(0.5, "rgba(255,255,255,.55)"); s.addColorStop(1, "rgba(255,255,255,0)");
    return s;
  })();
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  LAYERS.forEach((l, i) => {
    const { points, depth } = projectLayer(i, pose.open, tilt, lay);
    ctx.beginPath(); points.forEach(([x, y], n) => (n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = l.color ?? P.core; ctx.lineWidth = l.w * lay.scale * depth;
    ctx.shadowColor = l.color ?? P.coreGlow; ctx.shadowBlur = (l.color ? 18 + 24 * pose.flash : 30 * pose.flash) * px * (h >= 200 ? 1 : 0.5);
    ctx.stroke();
    // o reflexo entra logo depois de cada faixa: as de cima cobrem o meio dele, e ele nunca pinta o fundo
    if (shine) { ctx.shadowBlur = 0; ctx.strokeStyle = shine; ctx.stroke(); }
  });
  ctx.restore();
}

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
  observeVisible?(el: Element, f: (visible: boolean) => void): Obs;
  observeSize?(el: Element, f: () => void): Obs;
  /** posição do mouse sobre o canvas, de -1 a 1 nos dois eixos; `null` quando sai. Toque não inclina. */
  onPointer?(el: Element, f: (p: { x: number; y: number } | null) => void): () => void;
};
export function browserEnv(): LogoEnv {
  return {
    matchMedia: (q) => window.matchMedia(q), requestAnimationFrame: (f) => window.requestAnimationFrame(f), cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
    now: () => performance.now(), dpr: () => window.devicePixelRatio || 1, isHidden: () => document.hidden,
    onVisibility: (f) => { document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); },
    observeVisible: (el, f) => { const o = new IntersectionObserver(([e]) => f(e.isIntersecting), { threshold: 0.05 }); o.observe(el); return o; },
    observeSize: (el, f) => { const o = new ResizeObserver(() => f()); o.observe(el); return o; },
    onPointer: (el, f) => {
      const move = (e: Event) => { const p = e as PointerEvent; if (p.pointerType !== "mouse") return; const r = el.getBoundingClientRect();
        f({ x: clamp(((p.clientX - r.left) / r.width) * 2 - 1, -1, 1), y: clamp(((p.clientY - r.top) / r.height) * 2 - 1, -1, 1) }); };
      const leave = () => f(null);
      el.addEventListener("pointermove", move); el.addEventListener("pointerleave", leave);
      return () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
    },
  };
}

/* ---------- motor: tamanho, tema, pausa, movimento reduzido ---------- */
/** Desliga tudo ao ser chamada; `setPaused` é o botão: em pausa a logo fica montada e parada. */
export type LogoHandle = (() => void) & { setPaused(paused: boolean): void };

/** Liga a animação num canvas. `onFail`: o navegador não conseguiu desenhar (no 1º quadro ou depois) — o motor já se desligou e
 *  quem chamou mostra outra coisa no lugar. */
export function mountLogoLight(canvas: HTMLCanvasElement, env: LogoEnv = browserEnv(), onFail: () => void = () => {}): LogoHandle {
  const ctx = canvas.getContext("2d"); if (!ctx) { onFail(); return Object.assign(() => {}, { setPaused: () => {} }); }
  let lay = layoutFor(PANEL_H);
  const mqReduce = env.matchMedia("(prefers-reduced-motion: reduce)"), mqDark = env.matchMedia("(prefers-color-scheme: dark)");
  const mqSlow = env.matchMedia("(max-width: 1023px), (pointer: coarse)");
  let t = 0, last = env.now(), raf = 0, visible = true, stopped = false, paused = false;
  let target: LogoTilt = { yaw: 0, pitch: 0 }; const tilt: LogoTilt = { yaw: 0, pitch: 0 };
  let drawn = "";                                                   // retrato do último quadro: igual = não redesenha
  const theme = (): LogoTheme => (mqDark.matches ? "dark" : "light");
  const parked = () => mqReduce.matches || paused;                  // logo montada, sem movimento
  const state = () => (parked() ? STILL_POSE : logoPose(t));
  let release = () => {};                                           // solta os ouvintes; definida quando todos estão ligados
  const render = () => {
    if (stopped) return;
    try {
      const pose = state(), lean = parked() ? { yaw: 0, pitch: 0 } : tilt;
      const k = canvas.width / LOGO_W;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.setTransform(k, 0, 0, k, 0, 0);
      drawLogoFrame(ctx, pose, theme(), lay, lean, k);
      drawn = key(pose, lean);
    } catch { stop(); onFail(); }                                   // erro de desenho: desliga de vez, sem repetir a cada quadro
  };
  const key = (p: LogoPose, l: LogoTilt) => [p.open, p.flash, p.shine, l.yaw, l.pitch].map((v) => v.toFixed(4)).join();
  /** o formato do quadro vem do CSS (painel 440×300 ou faixa baixa no celular); a altura lógica acompanha */
  const resize = () => {
    const dpr = Math.min(mqSlow.matches ? 1.5 : 2, env.dpr()), w = canvas.clientWidth || LOGO_W, h = canvas.clientHeight || (w * PANEL_H) / LOGO_W;
    lay = layoutFor((LOGO_W * h) / w);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); render();
  };
  /** só anima com a aba à mostra, o canvas na tela, sem pausa e sem "reduzir movimento"; fora disso o laço PARA (sem rAF agendado) */
  const canRun = () => !stopped && !parked() && visible && !env.isHidden();
  const halt = () => { if (raf) env.cancelAnimationFrame(raf); raf = 0; };
  function stop() { if (stopped) return; stopped = true; halt(); release(); }
  const loop = (now: number) => {
    if (!canRun()) { raf = 0; return; }
    raf = env.requestAnimationFrame(loop);
    if (mqSlow.matches && now - last < 30) return;                 // telas pequenas/toque: ~30 quadros por segundo
    const dt = clamp((now - last) / 1000, 0, 0.1); last = now;       // nunca anda para trás nem salta
    t += dt;
    const follow = 1 - Math.pow(0.92, dt * 60);
    tilt.yaw += (target.yaw - tilt.yaw) * follow; tilt.pitch += (target.pitch - tilt.pitch) * follow;
    if (key(logoPose(t), tilt) !== drawn) render();                // em repouso não gasta processador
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
  const offPointer = env.onPointer?.(canvas, (p) => { target = p ? { yaw: p.x * 0.28, pitch: p.y * 0.2 } : { yaw: 0, pitch: 0 }; });
  const vis = env.observeVisible?.(canvas, (v) => { visible = v; sync(); });
  const size = env.observeSize?.(canvas, resize);                    // o ResizeObserver já mede e desenha na 1ª observação
  release = () => {
    mqReduce.removeEventListener?.("change", onReduce); mqDark.removeEventListener?.("change", onTheme); mqDpr.removeEventListener?.("change", onDpr);
    offVis(); offPointer?.(); vis?.disconnect(); size?.disconnect();
  };
  if (!size) resize();
  start();
  return Object.assign(() => stop(), { setPaused: (v: boolean) => { if (stopped || paused === v) return; paused = v; render(); sync(); } });
}
