import { describe, expect, it } from "vitest";
import { whatsappDigits } from "../phone";

describe("número do WhatsApp (ficha do cliente, r310 B2)", () => {
  it("DDD + número ganha o 55, com ou sem o zero de interurbano na frente", () => {
    for (const p of ["11999990000", "(11) 99999-0000", "(011) 99999-0000", "0 11 99999-0000", "+55 11 99999-0000", "55 11 99999-0000"]) expect(whatsappDigits(p), p).toBe("5511999990000");
    expect(whatsappDigits("11 9999-0000")).toBe("551199990000");
    expect(whatsappDigits("(55) 99999-0000")).toBe("5555999990000"); // DDD 55 não é o código do país
  });
  it("o que não dá para entender não gera link", () => {
    for (const p of ["11 99999-0000 r. 12", "+1 212 555 0100", "javascript:alert(1)", "99999-0000", "00900001222", "015 11 99999-0000", "", null, undefined]) expect(whatsappDigits(p), String(p)).toBeNull();
  });
});
