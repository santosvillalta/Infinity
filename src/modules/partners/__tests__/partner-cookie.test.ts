/**
 * R-221 (Arq 51): o cookie do clique só guarda o apelido e a validade, ASSINADOS. Forjado, adulterado, vencido ou esticado além do teto
 * → como se não houvesse cookie (sem desconto, sem faixa, sem marca no pedido).
 */
import { describe, expect, it } from "vitest";
import { decodePartnerCookie, encodePartnerCookie, partnerCookieOptions } from "../partner-cookie";
import { partnersConfig as P } from "@config/partners";

const NOW = new Date("2026-12-20T12:00:00Z");
const DAY = 86_400_000;

describe("cookie do link de parceiro", () => {
  it("ida e volta: o apelido e a validade voltam iguais; nada além disso no valor", () => {
    const c = encodePartnerCookie("rgbtech", 7, NOW);
    expect(c.maxAge).toBe(7 * 86_400);
    expect(c.value.split(".")).toHaveLength(3);
    expect(c.value.startsWith("rgbtech.")).toBe(true);
    expect(decodePartnerCookie(c.value, NOW)).toEqual({ slug: "rgbtech", expiresAt: c.expiresAt });
    expect(decodePartnerCookie(c.value, new Date(NOW.getTime() + 6 * DAY))).not.toBeNull();
  });
  it("vencido (passou dos dias do clique) → null", () => {
    const c = encodePartnerCookie("rgbtech", 7, NOW);
    expect(decodePartnerCookie(c.value, new Date(NOW.getTime() + 7 * DAY))).toBeNull();
  });
  it("forjado: trocar o apelido, esticar a validade ou inventar a assinatura → null", () => {
    const c = encodePartnerCookie("rgbtech", 7, NOW);
    const [slug, exp, sig] = c.value.split(".");
    expect(decodePartnerCookie(`outro.${exp}.${sig}`, NOW)).toBeNull();
    expect(decodePartnerCookie(`${slug}.${Number(exp) + 86_400}.${sig}`, NOW)).toBeNull();
    expect(decodePartnerCookie(`${slug}.${exp}.${"A".repeat(sig.length)}`, NOW)).toBeNull();
    expect(decodePartnerCookie(`${slug}.${exp}.${sig.slice(0, -1)}`, NOW)).toBeNull();
    expect(decodePartnerCookie(`${slug}.${exp}`, NOW)).toBeNull();
    expect(decodePartnerCookie("rgbtech", NOW)).toBeNull();
  });
  it("lixo, vazio, longo demais ou apelido fora do formato → null (sem exceção)", () => {
    for (const bad of [null, undefined, "", ".", "..", "a.b.c.d", "x".repeat(121), "RGB.1999999999.x", "../a.1999999999.x", "rgbtech.abc.x", "rgbtech.-1.x"])
      expect(decodePartnerCookie(bad as string, NOW), String(bad)).toBeNull();
  });
  it("validade além do teto de dias é recusada mesmo assinada; o encode nunca passa do teto", () => {
    const far = encodePartnerCookie("rgbtech", 10_000, NOW);
    expect(far.maxAge).toBe(P.maxCookieDays * 86_400);
    expect(encodePartnerCookie("rgbtech", 0, NOW).maxAge).toBe(86_400);
    expect(() => encodePartnerCookie("../x", 7, NOW)).toThrow();
  });
  it("opções: httpOnly, SameSite=Lax, caminho / (Secure em produção)", () => {
    expect(partnerCookieOptions(60)).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 });
  });
});
