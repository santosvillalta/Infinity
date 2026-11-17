/**
 * Medição das vendas dos anúncios do Google (R-220 — docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md): regras PURAS de consentimento
 * e de configuração. Escrito ANTES do código.
 */
import { describe, expect, it } from "vitest";
import { CONSENT_COOKIE, CONSENT_MAX_AGE_SECONDS, adsConsentState, parseAdsConsent } from "../consent";
import { GOOGLE_COOKIE_NAME_RE, PURCHASE_MAX_AGE_MS, parseConversionId, parseConversionLabel } from "../config";

describe("consentimento de cookies (LGPD)", () => {
  it("só 'granted' e 'denied' valem; qualquer outra coisa é 'sem escolha'", () => {
    expect(parseAdsConsent("granted")).toBe("granted");
    expect(parseAdsConsent("denied")).toBe("denied");
    for (const v of [undefined, null, "", "GRANTED", "true", "1", "all", "granted ", "granted;denied"]) expect(parseAdsConsent(v as string | null | undefined), String(v)).toBeNull();
  });
  it("sem escolha e sem sinal do navegador: NEGADO por padrão e a faixa deve aparecer", () => {
    expect(adsConsentState(undefined, false)).toEqual({ consent: "denied", explicit: false, askUser: true });
  });
  it("escolha explícita vale e a faixa não volta", () => {
    expect(adsConsentState("granted", false)).toEqual({ consent: "granted", explicit: true, askUser: false });
    expect(adsConsentState("denied", false)).toEqual({ consent: "denied", explicit: true, askUser: false });
  });
  it("Sec-GPC/DNT sem escolha própria: negado e sem faixa; escolha explícita 'granted' ainda vale (foi a pessoa que quis)", () => {
    expect(adsConsentState(undefined, true)).toEqual({ consent: "denied", explicit: false, askUser: false });
    expect(adsConsentState("granted", true)).toEqual({ consent: "granted", explicit: true, askUser: false });
  });
  it("o cookie só guarda a escolha, por 6 meses", () => {
    expect(CONSENT_COOKIE).toBe("infinity_consent");
    expect(CONSENT_MAX_AGE_SECONDS).toBe(180 * 24 * 3600);
  });
});

describe("configuração: formato do código de conversão e do rótulo", () => {
  it("AW- + 6 a 12 dígitos", () => {
    expect(parseConversionId("AW-123456789")).toBe("AW-123456789");
    expect(parseConversionId("  AW-123456789  ")).toBe("AW-123456789");
    for (const v of ["", "aw-123456789", "G-ABC123", "AW-12", "AW-1234567890123", "AW-123456789/abc", "AW-123456789\"><script>", "https://x", "AW-12 3456789", undefined, null, 5])
      expect(parseConversionId(v as string), String(v)).toBeNull();
  });
  it("rótulo: letras, números, - e _ (8 a 64)", () => {
    expect(parseConversionLabel("AbC-dEf_123")).toBe("AbC-dEf_123");
    for (const v of ["", "curto", "tem espaço aqui", "a/b/c/d/e/f/g", "x".repeat(65), "rótulo-ação", "abc12345'", undefined, null]) expect(parseConversionLabel(v as string), String(v)).toBeNull();
  });
  it("a página do pedido só mede venda dos últimos 7 dias", () => { expect(PURCHASE_MAX_AGE_MS).toBe(7 * 24 * 3600 * 1000); });
  it("cookies do Google que a recusa apaga", () => {
    for (const n of ["_gcl_au", "_gcl_aw", "_gcl_dc", "_gac_UA-1", "_gac_gb_123", "_ga", "_ga_ABC123", "_gid", "_gat", "FPLC"]) expect(GOOGLE_COOKIE_NAME_RE.test(n), n).toBe(true);
    for (const n of ["infinity_consent", "infinity_stats", "infinity_sid", "authjs.session-token", "garden", "_gx"]) expect(GOOGLE_COOKIE_NAME_RE.test(n), n).toBe(false);
  });
});
