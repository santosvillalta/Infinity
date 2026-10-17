/**
 * B1 (R-02) — TOTP do painel (RFC 6238 / RFC 4226) sem dependência nova: vetores oficiais, janela ±1 passo, base32 e o
 * endereço `otpauth://` que o aplicativo autenticador lê. docs/05-seguranca/R-02_2FA_PAINEL.md §4.3.
 */
import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, formatSecretForHumans, generateTotpSecret, hotp, matchTotp, otpauthUri, TOTP, totpCode, totpStep } from "../totp";

const RFC_SECRET = Buffer.from("12345678901234567890", "ascii");

describe("HOTP (RFC 4226, apêndice D)", () => {
  it("os 10 valores oficiais (6 dígitos)", () => {
    const esperado = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
    expect(esperado.map((_, i) => hotp(RFC_SECRET, i))).toEqual(esperado);
  });
});

describe("TOTP (RFC 6238, apêndice B — SHA-1, 8 dígitos)", () => {
  it.each([[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]])(
    "T = %i s → %s", (t, code) => {
      expect(hotp(RFC_SECRET, totpStep(t * 1000), 8)).toBe(code);
    });
  it("6 dígitos = os 6 últimos do valor de 8 (mesmo truncamento)", () => {
    const b32 = base32Encode(RFC_SECRET);
    expect(totpCode(b32, 59_000)).toBe("287082");
    expect(totpCode(b32, 1111111109_000)).toBe("081804");
  });
});

describe("base32 (RFC 4648)", () => {
  it("vetores do RFC 4648 §10 (sem preenchimento)", () => {
    const v: [string, string][] = [["", ""], ["f", "MY"], ["fo", "MZXQ"], ["foo", "MZXW6"], ["foob", "MZXW6YQ"], ["fooba", "MZXW6YTB"], ["foobar", "MZXW6YTBOI"]];
    for (const [plain, enc] of v) { expect(base32Encode(Buffer.from(plain))).toBe(enc); expect(base32Decode(enc).toString()).toBe(plain); }
  });
  it("decodifica com espaços, minúsculas e '=' (como a pessoa digita/copia); recusa caractere inválido", () => {
    expect(base32Decode("mzxw 6ytb oi==").toString()).toBe("foobar");
    expect(() => base32Decode("MZXW1")).toThrow();
  });
  it("segredo novo: 160 bits (32 caracteres base32), aleatório, mostrado em grupos de 4", () => {
    const a = generateTotpSecret(); const b = generateTotpSecret();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(a)).toHaveLength(TOTP.secretBytes);
    expect(a).not.toBe(b);
    expect(formatSecretForHumans(a)).toBe(a.match(/.{4}/g)!.join(" "));
  });
});

describe("conferência do código (janela ±1 passo = relógio do celular até ~30 s fora)", () => {
  const secret = generateTotpSecret();
  const agora = 1_760_000_000_000; // um instante fixo
  const passo = totpStep(agora);
  it("código do passo atual, do anterior e do seguinte valem e devolvem o PASSO (para o anti-repetição)", () => {
    expect(matchTotp(secret, totpCode(secret, agora), agora)).toBe(passo);
    expect(matchTotp(secret, totpCode(secret, agora - 30_000), agora)).toBe(passo - 1);
    expect(matchTotp(secret, totpCode(secret, agora + 30_000), agora)).toBe(passo + 1);
  });
  it("dois passos fora não vale; código errado, curto, com letra ou de outro segredo não vale", () => {
    expect(matchTotp(secret, totpCode(secret, agora - 60_000), agora)).toBeNull();
    expect(matchTotp(secret, totpCode(secret, agora + 60_000), agora)).toBeNull();
    const certo = totpCode(secret, agora);
    const errado = String((Number(certo) + 1) % 1_000_000).padStart(6, "0");
    for (const c of [errado, "12345", "1234567", "12a456", "", generateTotpSecret()]) expect(matchTotp(secret, c, agora), c).toBeNull();
    expect(matchTotp(generateTotpSecret(), certo, agora)).toBeNull();
  });
  it("aceita espaços no meio (\"123 456\"), como os aplicativos mostram", () => {
    const c = totpCode(secret, agora);
    expect(matchTotp(secret, `${c.slice(0, 3)} ${c.slice(3)}`, agora)).toBe(passo);
  });
});

describe("otpauth:// (o que o QR code carrega)", () => {
  it("emissor e conta codificados; segredo, algoritmo, dígitos e período explícitos", () => {
    const uri = otpauthUri({ secret: "JBSWY3DPEHPK3PXP", account: "dono@exemplo.com", issuer: "Infinity Technology" });
    expect(uri).toBe("otpauth://totp/Infinity%20Technology:dono%40exemplo.com?secret=JBSWY3DPEHPK3PXP&issuer=Infinity%20Technology&algorithm=SHA1&digits=6&period=30");
  });
});
