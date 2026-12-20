/**
 * r250 M-1 (R-221): a faixa nunca promete uma data depois do fim do parceiro. Vale o que acabar PRIMEIRO: o clique ou a data de fim do
 * cadastro — que é EXCLUSIVA no motor de cupom (no instante `endsAt` o desconto já não vale).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ endsAt: null as Date | null }));
vi.mock("../partners.public-repo", () => ({ findPartnerBySlug: async (slug: string) => ({ id: "p1", slug, name: "RGBTech", cookieDays: 7, display: {},
  coupon: { code: "PARCEIRO-X", type: "percent", value: 10, isActive: true, startsAt: null, endsAt: h.endsAt } }) }));
import { encodePartnerCookie } from "../partner-cookie";
import { resolvePartnerClick } from "../partners.service";
import { partnerUntilLabel } from "../partner-rules";

const NOW = new Date("2026-12-22T15:30:00-03:00");
const click = async () => (await resolvePartnerClick(encodePartnerCookie("rgbtech", 7, NOW).value, NOW))!;
beforeEach(() => { h.endsAt = null; });

describe("validade mostrada na faixa = o que acabar primeiro", () => {
  it("sem data de fim: a validade do clique (7 dias)", async () => {
    const p = await click();
    expect(p.expiresAt.toISOString()).toBe(new Date("2026-12-29T15:30:00-03:00").toISOString());
    expect(partnerUntilLabel(p)).toBe("29/12");
  });
  it("o parceiro termina antes do clique: vale o fim do parceiro; meia-noite (exclusiva) → o último dia é o ANTERIOR", async () => {
    h.endsAt = new Date("2026-12-25T00:00:00-03:00");
    const p = await click();
    expect(p.expiresAt).toEqual(h.endsAt);
    expect(partnerUntilLabel(p)).toBe("24/12");
  });
  it("o parceiro termina no meio do dia: a hora aparece (só o dia prometeria horas que não valem)", async () => {
    h.endsAt = new Date("2026-12-24T10:00:00-03:00");
    expect(partnerUntilLabel(await click())).toBe("24/12 às 10h");
    h.endsAt = new Date("2026-12-24T18:30:00-03:00");
    expect(partnerUntilLabel(await click())).toBe("24/12 às 18h30");
  });
  it("o parceiro termina DEPOIS do clique: vale o clique, só com o dia", async () => {
    h.endsAt = new Date("2027-01-10T10:00:00-03:00");
    expect(partnerUntilLabel(await click())).toBe("29/12");
  });
  it("no instante do fim o parceiro já não vale (exclusivo, como no motor)", async () => {
    h.endsAt = NOW;
    expect(await resolvePartnerClick(encodePartnerCookie("rgbtech", 7, NOW).value, NOW)).toBeNull();
  });
});
