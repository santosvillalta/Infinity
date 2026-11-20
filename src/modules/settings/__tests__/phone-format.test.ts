import { describe, expect, it } from "vitest";
import { formatBrPhone } from "../phone-format";

describe("telefone da loja por extenso (transparência — Merchant 18/11/2026)", () => {
  it("celular de 11 dígitos, com ou sem 55 e pontuação, vira (DD) 9XXXX-XXXX e tel:+55…", () => {
    for (const n of ["11970364657", "5511970364657", "+55 (11) 97036-4657", "(11) 97036-4657", "55 11 97036 4657"]) {
      expect(formatBrPhone(n), n).toEqual({ display: "(11) 97036-4657", tel: "tel:+5511970364657" });
    }
  });
  it("fixo de 10 dígitos", () => {
    expect(formatBrPhone("1133334444")).toEqual({ display: "(11) 3333-4444", tel: "tel:+551133334444" });
  });
  it("não inventa: vazio, placeholder, curto, longo ou DDD inválido → null", () => {
    for (const n of [null, undefined, "", "[CONFIGURAR]", "1234", "123456789012345", "0197036465", "11970364", "5511970"]) expect(formatBrPhone(n as string), String(n)).toBeNull();
    expect(formatBrPhone("12125551234")).toBeNull();      // número estrangeiro de 11 dígitos não vira "(12) 12555-1234"
    expect(formatBrPhone("0011970364657")).toBeNull();
    expect(formatBrPhone("01970364657")).toBeNull();
  });
});
