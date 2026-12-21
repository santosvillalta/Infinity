/**
 * Vídeo que toca sozinho ao rolar (Projetos, produto e início) — regras PURAS, sem DOM, para testar.
 * Fonte: coordenacao/marketing/videos-verticais/PESQUISA_VIDEOS_VERTICAIS.md §11.2. O componente `scroll-video.tsx` só aplica estas regras.
 * Números de "quantos ao mesmo tempo" são regra de prudência (não há número oficial dos navegadores).
 */
export const SCROLL_VIDEO = {
  /** começa quando pelo menos 60% do vídeo está visível */
  playRatio: 0.6,
  /** repete 3 vezes e para na capa com ▶ (WCAG 2.2.2: movimento automático acima de 5 s precisa poder parar) */
  maxLoops: 3,
  /** no máximo 1 tocando por vez no celular (roteiro dito ao dono) e 3 no computador; regra de prudência, sem número oficial dos navegadores */
  maxPlayingPhone: 1,
  maxPlayingDesktop: 3,
  phoneMaxWidth: 480,
  /** começa a baixar só o início do arquivo quando está a ~1/3 de tela de aparecer */
  preloadMargin: "35% 10% 35% 10%",
  thresholds: [0, 0.25, 0.6, 0.9, 1],
} as const;

export type ScrollVideoEnv = { reducedMotion: boolean; saveData: boolean; effectiveType?: string | null };
/** Tocar sozinho só se a pessoa não pediu menos movimento, não ligou a economia de dados e a conexão não é 2G (Safari/Firefox não informam: vale o resto). */
export const autoplayAllowed = (e: ScrollVideoEnv): boolean =>
  !e.reducedMotion && !e.saveData && !["slow-2g", "2g"].includes(e.effectiveType ?? "");

export const maxPlaying = (viewportWidth: number): number =>
  viewportWidth <= SCROLL_VIDEO.phoneMaxWidth ? SCROLL_VIDEO.maxPlayingPhone : SCROLL_VIDEO.maxPlayingDesktop;

export type Candidate = { id: string; ratio: number; centerY: number; plays: number; pausedByUser: boolean; manual: boolean };
/**
 * Quais vídeos devem estar tocando agora: visíveis (≥ 60%), que a pessoa não pausou, com repetições sobrando; sem permissão de tocar sozinho
 * só os que a pessoa mandou tocar (`manual`). Se passar do limite, ficam os mais perto do meio da tela.
 */
export function pickPlaying(cands: Candidate[], opts: { auto: boolean; viewportHeight: number; viewportWidth: number }): string[] {
  const mid = opts.viewportHeight / 2;
  return cands
    .filter((c) => c.ratio >= SCROLL_VIDEO.playRatio && !c.pausedByUser && c.plays < SCROLL_VIDEO.maxLoops && (opts.auto || c.manual))
    .sort((a, b) => Math.abs(a.centerY - mid) - Math.abs(b.centerY - mid) || a.id.localeCompare(b.id))
    .slice(0, maxPlaying(opts.viewportWidth))
    .map((c) => c.id);
}
