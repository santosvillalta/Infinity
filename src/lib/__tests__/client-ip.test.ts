import { describe, expect, it } from "vitest";
import { normalizeIp, resolveClientIp, type ClientIpPolicy } from "../client-ip";

/** 26C.1 (R-01) — resolvedor de IP com confiança explícita de proxy. */
const H = (h: Record<string, string>) => new Headers(h);
const NONE: ClientIpPolicy = { source: "none", hops: 1 };
const REAL: ClientIpPolicy = { source: "x-real-ip", hops: 1 };
const XFF1: ClientIpPolicy = { source: "x-forwarded-for", hops: 1 };
const XFF2: ClientIpPolicy = { source: "x-forwarded-for", hops: 2 };

describe("normalizeIp", () => {
  it("IPv4 e IPv6 válidos; IPv6 canônico e minúsculo; IPv4-mapped vira IPv4", () => {
    expect(normalizeIp(" 203.0.113.9 ")).toBe("203.0.113.9");
    expect(normalizeIp("2001:DB8:0:0:0:0:0:1")).toBe("2001:db8::1");
    expect(normalizeIp("::ffff:198.51.100.7")).toBe("198.51.100.7");
    expect(normalizeIp("::FFFF:c633:6407")).toBe("198.51.100.7");
  });
  it("recusa lixo, porta, zona, colchetes, lista e string gigante", () => {
    for (const v of ["", "abc", "1.2.3.4:8080", "[2001:db8::1]:443", "fe80::1%eth0", "1.2.3.4, 5.6.7.8", "999.1.1.1", "1.2.3", "1.2.3.4 5", "x".repeat(5000), "<script>"]) expect(normalizeIp(v), v).toBeNull();
  });
  it("privado e localhost são IPs válidos (a política decide se são confiáveis, não o valor)", () => {
    expect(normalizeIp("10.0.0.5")).toBe("10.0.0.5");
    expect(normalizeIp("127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeIp("::1")).toBe("::1");
  });
});

describe("resolveClientIp — política `none` (padrão)", () => {
  it("nenhum header é confiável: XFF, X-Real-IP e Forwarded forjados → IP desconhecido", () => {
    expect(resolveClientIp(H({ "x-forwarded-for": "1.1.1.1", "x-real-ip": "2.2.2.2", forwarded: "for=3.3.3.3" }), NONE)).toEqual({ ip: null, source: "none", reason: "untrusted" });
    expect(resolveClientIp(H({}), NONE).ip).toBeNull();
  });
});

describe("resolveClientIp — `x-real-ip` (proxy sobrescreve)", () => {
  it("valor único válido; ausente/lista/gigante/malformado → null (sem cair em outro header)", () => {
    expect(resolveClientIp(H({ "x-real-ip": "203.0.113.4" }), REAL).ip).toBe("203.0.113.4");
    expect(resolveClientIp(H({ "x-forwarded-for": "203.0.113.4" }), REAL)).toMatchObject({ ip: null, reason: "missing" });
    expect(resolveClientIp(H({ "x-real-ip": "1.1.1.1, 2.2.2.2" }), REAL)).toMatchObject({ ip: null, reason: "malformed" });
    expect(resolveClientIp(H({ "x-real-ip": "9".repeat(2000) }), REAL)).toMatchObject({ ip: null, reason: "malformed" });
  });
  it("conflito: XFF e Forwarded diferentes não mudam o resultado", () => {
    expect(resolveClientIp(H({ "x-real-ip": "203.0.113.4", "x-forwarded-for": "1.1.1.1", forwarded: "for=2.2.2.2" }), REAL).ip).toBe("203.0.113.4");
  });
});

describe("resolveClientIp — `x-forwarded-for` com saltos confiáveis (proxy acrescenta)", () => {
  it("1 salto: o valor MAIS À DIREITA (escrito pelo proxy) — o que o visitante mandou à esquerda é ignorado", () => {
    expect(resolveClientIp(H({ "x-forwarded-for": "203.0.113.50" }), XFF1).ip).toBe("203.0.113.50");
    for (const spoof of ["1.1.1.1", "2.2.2.2", "3.3.3.3", "1.1.1.1, 9.9.9.9"])
      expect(resolveClientIp(H({ "x-forwarded-for": `${spoof}, 203.0.113.50` }), XFF1).ip).toBe("203.0.113.50");
  });
  it("2 saltos (CDN → proxy → app): o penúltimo; cadeia curta demais → null", () => {
    expect(resolveClientIp(H({ "x-forwarded-for": "1.1.1.1, 198.51.100.20, 10.0.0.2" }), XFF2).ip).toBe("198.51.100.20");
    expect(resolveClientIp(H({ "x-forwarded-for": "198.51.100.20" }), XFF2)).toMatchObject({ ip: null, reason: "short-chain" });
  });
  it("IPv6 e IPv4-mapped na cadeia; entrada malformada na posição confiável → null (nunca pega outra)", () => {
    expect(resolveClientIp(H({ "x-forwarded-for": "1.1.1.1, 2001:DB8::7" }), XFF1).ip).toBe("2001:db8::7");
    expect(resolveClientIp(H({ "x-forwarded-for": "1.1.1.1, ::ffff:203.0.113.9" }), XFF1).ip).toBe("203.0.113.9");
    expect(resolveClientIp(H({ "x-forwarded-for": "203.0.113.50, lixo" }), XFF1)).toMatchObject({ ip: null, reason: "malformed" });
  });
  it("centenas de valores ou header gigante → null; ausente → null (não usa X-Real-IP como fallback)", () => {
    expect(resolveClientIp(H({ "x-forwarded-for": Array.from({ length: 200 }, (_, i) => `10.0.${i % 250}.1`).join(", ") }), XFF1)).toMatchObject({ ip: null, reason: "malformed" });
    expect(resolveClientIp(H({ "x-real-ip": "203.0.113.4" }), XFF1)).toMatchObject({ ip: null, reason: "missing" });
  });
});
