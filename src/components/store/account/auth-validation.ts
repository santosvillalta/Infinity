/**
 * Conta do cliente: os botões ficam SEMPRE ativos (botão desativado não explica o que falta e, com o preenchimento
 * automático do navegador, parece travado). Ao enviar, esta checagem local aponta o primeiro campo vazio, com uma
 * mensagem que diz o que fazer, sem chamar o servidor. Só confere PREENCHIMENTO: formato, senha certa, código válido,
 * limites e mensagens neutras continuam decididos no servidor, como antes.
 */
export type Check = { field: string; ok: boolean; message: string };
export type Missing = { ok: false; field: string; error: string };

export function checkBeforeSend(checks: Check[]): Missing | null {
  const bad = checks.find((c) => !c.ok);
  return bad ? { ok: false, field: bad.field, error: bad.message } : null;
}

const EMAIL: Check["message"] = "Informe o e-mail da sua conta.";
export const emailCheck = (email: string): Check => ({ field: "email", ok: email.trim() !== "", message: EMAIL });
export const loginChecks = (email: string, password: string): Check[] =>
  [emailCheck(email), { field: "password", ok: password !== "", message: "Informe a senha." }];
export const codeChecks = (code: string): Check[] =>
  [{ field: "code", ok: /^\d{6}$/.test(code), message: "Digite os 6 dígitos do código enviado ao seu e-mail." }];
