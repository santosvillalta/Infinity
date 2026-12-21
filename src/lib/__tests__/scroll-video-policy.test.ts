import { describe, expect, it } from "vitest";
import { autoplayAllowed, maxPlaying, pickPlaying, SCROLL_VIDEO, type Candidate } from "../scroll-video-policy";

const c = (id: string, over: Partial<Candidate> = {}): Candidate => ({ id, ratio: 1, centerY: 400, plays: 0, pausedByUser: false, manual: false, ...over });
const view = { auto: true, viewportHeight: 800, viewportWidth: 390 };

describe("vídeo ao rolar — quando pode tocar sozinho", () => {
  it("toca sozinho por padrão", () => expect(autoplayAllowed({ reducedMotion: false, saveData: false })).toBe(true));
  it("não toca sozinho com 'reduzir movimento', economia de dados ou 2G", () => {
    expect(autoplayAllowed({ reducedMotion: true, saveData: false })).toBe(false);
    expect(autoplayAllowed({ reducedMotion: false, saveData: true })).toBe(false);
    expect(autoplayAllowed({ reducedMotion: false, saveData: false, effectiveType: "2g" })).toBe(false);
    expect(autoplayAllowed({ reducedMotion: false, saveData: false, effectiveType: "slow-2g" })).toBe(false);
  });
  it("conexão 3g/4g ou desconhecida (Safari, Firefox) não bloqueia", () => {
    for (const t of ["3g", "4g", undefined, null]) expect(autoplayAllowed({ reducedMotion: false, saveData: false, effectiveType: t })).toBe(true);
  });
});

describe("vídeo ao rolar — quais tocam", () => {
  it("limites: 2 no celular, 3 no computador, 3 repetições, 60% visível", () => {
    expect(maxPlaying(390)).toBe(2); expect(maxPlaying(480)).toBe(2); expect(maxPlaying(481)).toBe(3); expect(maxPlaying(1440)).toBe(3);
    expect(SCROLL_VIDEO.maxLoops).toBe(3); expect(SCROLL_VIDEO.playRatio).toBe(0.6);
  });
  it("só os visíveis em 60% ou mais", () => {
    expect(pickPlaying([c("a", { ratio: 0.59 }), c("b", { ratio: 0.6 })], view)).toEqual(["b"]);
  });
  it("no celular, no máximo 2: ficam os mais perto do meio da tela", () => {
    const r = pickPlaying([c("a", { centerY: 100 }), c("b", { centerY: 390 }), c("c", { centerY: 700 })], view);
    expect(r).toEqual(["b", "a"]);
  });
  it("no computador, até 3", () => {
    const r = pickPlaying([c("a"), c("b"), c("c"), c("d")], { ...view, viewportWidth: 1440 });
    expect(r).toHaveLength(3);
  });
  it("quem a pessoa pausou ou que já repetiu 3 vezes não volta sozinho", () => {
    expect(pickPlaying([c("a", { pausedByUser: true }), c("b", { plays: 3 }), c("c", { plays: 2 })], view)).toEqual(["c"]);
  });
  it("sem permissão de tocar sozinho, só o que a pessoa mandou tocar", () => {
    const r = pickPlaying([c("a"), c("b", { manual: true })], { ...view, auto: false });
    expect(r).toEqual(["b"]);
  });
});
