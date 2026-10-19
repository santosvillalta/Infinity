/**
 * LGPD parte 1 (R-08 §12): a escolha "Recusar estatística" é o cookie `infinity_stats` e vale na MESMA chave do `Sec-GPC`/`DNT`
 * (`optedOut`). Funções puras: sem banco, sem Next.
 */
import { describe, expect, it } from "vitest";
import { STATS_COOKIE, STATS_COOKIE_MAX_AGE_SECONDS, parseStatsChoice, statsChoiceFromCookieHeader } from "../stats-choice";
import { optedOut } from "../collect";

const hdr = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });

describe("cookie da escolha de estatística", () => {
  it("o nome e a validade combinados (1 ano)", () => {
    expect(STATS_COOKIE).toBe("infinity_stats");
    expect(STATS_COOKIE_MAX_AGE_SECONDS).toBe(365 * 24 * 3600);
  });

  it.each([
    [null, null], [undefined, null], ["", null], ["a=b", null], ["infinity_stats=off", "off"], ["x=1; infinity_stats=seen; y=2", "seen"],
    ["infinity_stats=OFF", null], ["infinity_stats=offx", null], ["infinity_stats=", null], ["infinity_stats=on", null], ["infinity_stats=1", null],
    ["xinfinity_stats=off", null], ["infinity_stats_x=off", null], ["a=infinity_stats=off", null],
    ["infinity_stats=off; infinity_stats=seen", "off"], ["  infinity_stats=off  ", "off"],
  ] as const)("cabeçalho %j → %j (só os dois valores da lista; qualquer outro é 'sem escolha')", (cookie, esperado) => {
    expect(statsChoiceFromCookieHeader(cookie)).toBe(esperado);
  });
});

describe("valor do cookie (cookies() do Next, sem cabeçalho)", () => {
  it.each([["off", "off"], ["seen", "seen"], ["OFF", null], ["on", null], ["", null], [null, null], [undefined, null], ["off ", null]] as const)("%j → %j", (v, esperado) => {
    expect(parseStatsChoice(v)).toBe(esperado);
  });
});

describe("optedOut: a recusa do cookie vale junto com Sec-GPC e DNT", () => {
  it("cookie 'off' recusa; 'seen' (só 'entendi') não recusa; nada não recusa", () => {
    expect(optedOut(hdr({ cookie: "infinity_stats=off" }))).toBe(true);
    expect(optedOut(hdr({ cookie: "infinity_stats=seen" }))).toBe(false);
    expect(optedOut(hdr({ cookie: "outro=1" }))).toBe(false);
    expect(optedOut(hdr({}))).toBe(false);
  });
  it("Sec-GPC e DNT continuam valendo, com ou sem cookie", () => {
    expect(optedOut(hdr({ "sec-gpc": "1" }))).toBe(true);
    expect(optedOut(hdr({ dnt: "1" }))).toBe(true);
    expect(optedOut(hdr({ "sec-gpc": "1", cookie: "infinity_stats=seen" }))).toBe(true);
    expect(optedOut(hdr({ "sec-gpc": "0", dnt: "0" }))).toBe(false);
  });
  it("cookie forjado com valor estranho não recusa nem quebra", () => {
    expect(optedOut(hdr({ cookie: "infinity_stats=%00;;===" }))).toBe(false);
    expect(optedOut(hdr({ cookie: `infinity_stats=${"o".repeat(5000)}` }))).toBe(false);
  });
});
