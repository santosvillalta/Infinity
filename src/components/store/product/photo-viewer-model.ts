/** Regras puras da ampliação de foto (sem DOM): navegação circular, decisão de deslize e duplo toque. Testadas em
 *  `__tests__/photo-viewer-model.test.ts`; o componente `photo-viewer.tsx` só liga estes cálculos aos eventos. */

/** Índice vizinho, circular (1ª ↔ última), igual às miniaturas da galeria. Lista vazia → 0. */
export function stepIndex(index: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return (((index + delta) % total) + total) % total;
}

/** Contador acessível "2 de 5". */
export function counterLabel(index: number, total: number): string {
  return `${index + 1} de ${total}`;
}

/** Deslize horizontal: -1 = próxima foto (dedo foi para a esquerda), +1 = anterior, 0 = não é deslize.
 *  Exige deslocamento mínimo e que o gesto seja mais horizontal que vertical (rolagem/pinça não troca de foto). */
export const SWIPE_MIN_PX = 48;
export function swipeDelta(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? -1 : 1;
}

/** Duplo toque: dois toques em até 320 ms e a menos de 32 px um do outro. */
export const DOUBLE_TAP_MS = 320;
export const DOUBLE_TAP_PX = 32;
export function isDoubleTap(prev: { t: number; x: number; y: number } | null, now: { t: number; x: number; y: number }): boolean {
  if (!prev) return false;
  return now.t - prev.t <= DOUBLE_TAP_MS && Math.hypot(now.x - prev.x, now.y - prev.y) <= DOUBLE_TAP_PX;
}

/** Fração (0–1) do ponto tocado dentro da área, para centralizar o zoom ali. Fora da faixa → fica nas bordas. */
export function pointFraction(offset: number, size: number): number {
  if (size <= 0) return 0.5;
  return Math.min(1, Math.max(0, offset / size));
}
