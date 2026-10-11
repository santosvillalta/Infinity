import { describe, expect, it } from "vitest";
import { checkBeforeSend, loginChecks, codeChecks } from "../auth-validation";

describe("conta do cliente: botão sempre ativo, checagem ao enviar", () => {
  it("nada faltando → envia (null)", () => {
    expect(checkBeforeSend(loginChecks("ana@exemplo.com", "uma frase longa"))).toBeNull();
    expect(checkBeforeSend(codeChecks("123456"))).toBeNull();
  });

  it("aponta o PRIMEIRO campo que falta, com mensagem que diz o que fazer (sem chamar o servidor)", () => {
    expect(checkBeforeSend(loginChecks("", ""))).toEqual({ ok: false, field: "email", error: "Informe o e-mail da sua conta." });
    expect(checkBeforeSend(loginChecks("ana@exemplo.com", ""))).toEqual({ ok: false, field: "password", error: "Informe a senha." });
    expect(checkBeforeSend(codeChecks("12"))).toEqual({ ok: false, field: "code", error: "Digite os 6 dígitos do código enviado ao seu e-mail." });
  });

  it("não confere formato nem senha: isso continua no servidor (só o que o botão desativado já exigia)", () => {
    expect(checkBeforeSend(loginChecks("nao-e-email", "x"))).toBeNull();
  });
});
