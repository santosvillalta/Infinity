/**
 * O CSS não lê TypeScript: repete as cores da marca. Este teste obriga o CSS a bater com `config/brand-visual.ts` (a fonte), para as duas cópias
 * nunca divergirem sem alguém ver. Não compara fundo, borda nem as cores de estado do painel: só as cores e as tintas da MARCA.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { brandColors, brandTones, rgbTriplet } from "../brand-visual";
import { cssColorVars } from "./helpers/css-color-vars";

const css = cssColorVars(readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8"));
/** todos os valores de uma variável, em todos os blocos, na ordem em que aparecem */
const values = (name: string) => Object.values(css).flatMap((b) => (name in b ? [b[name]!.toLowerCase()] : []));
const lower = (s: string) => s.toLowerCase();

describe("cores da marca: o CSS bate com a configuração", () => {
  it("--st-r, --st-g e --st-b (vitrine)", () => {
    expect(values("--st-r")).toEqual([lower(brandColors.r)]);
    expect(values("--st-g")).toEqual([lower(brandColors.g)]);
    expect(values("--st-b")).toEqual([lower(brandColors.b)]);
  });
  it("--ad-rgb (painel): as três cores, na ordem, com o verde a 50%", () => {
    expect(values("--ad-rgb")).toEqual([`linear-gradient(90deg, ${lower(brandColors.r)}, ${lower(brandColors.g)} 50%, ${lower(brandColors.b)})`]);
  });
  it("tinta e cinza da logo: claro no padrão, escuro na preferência do sistema", () => {
    expect(values("--brand-ink")).toEqual([lower(brandTones.light.ink), lower(brandTones.dark.ink)]);
    expect(values("--brand-tech")).toEqual([lower(brandTones.light.tech), lower(brandTones.dark.tech)]);
  });
  it("rgbTriplet converte a cor para o formato do canvas e recusa valor torto", () => {
    expect(rgbTriplet(brandColors.b)).toBe("45,107,255");
    expect(rgbTriplet("#FF3355")).toBe("255,51,85");
    expect(() => rgbTriplet("2d6bff")).toThrow();
  });
});
