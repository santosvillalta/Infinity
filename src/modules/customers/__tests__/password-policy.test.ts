import { describe, expect, it } from "vitest";
import { customerPasswordError } from "../password-policy";

describe("política de senha do cliente", () => {
  it("aceita frases e senhas longas sem exigir tipos de caractere", () => {
    for (const ok of ["bancada de testes azul", "minhaloja2026peças", "Tela Quebrada Nunca Mais", "correct horse battery staple", "ç".repeat(3) + "abcdefghxyz"])
      expect(customerPasswordError(ok, { email: "cliente@exemplo.com" })).toBeNull();
  });
  it("recusa curta, longa demais, comum, sequência/repetição, poucos caracteres e o próprio e-mail", () => {
    expect(customerPasswordError("curta")).toMatch(/pelo menos 10/);
    expect(customerPasswordError("a".repeat(129))).toMatch(/no máximo 128/);
    for (const fraca of ["1234567890", "Senha12345", "qwertyuiop", "abcdefghijk", "9876543210", "abcabcabcabc", "12121212121", "aaaaaaaaaaaa", "ababababbaab"])
      expect(customerPasswordError(fraca), fraca).toMatch(/fácil de adivinhar/);
    expect(customerPasswordError("joao.silva2026!", { email: "joao.silva@exemplo.com" })).toMatch(/e-mail/);
    expect(customerPasswordError(undefined)).toMatch(/pelo menos/);
  });
});
