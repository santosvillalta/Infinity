/**
 * Valor do cookie de confirmação do cadastro (24B.2): `token.e-mail[.nome]`, partes em base64url. R-104: o NOME digitado no
 * cadastro viaja junto, para a conta ficar com o nome de quem provou ser dona do e-mail (e não com o de uma linha antiga).
 * O nome só vale com o token certo e o código do e-mail — quem consegue isso é a própria dona, que pode mudá-lo depois em
 * "Meus dados". Cookie antigo (`token.e-mail`) continua sendo lido; nome inválido é ignorado.
 */
import { hasControlChars } from "@/lib/text";

export type ConfirmationCookie = { token: string; email: string; name?: string };

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString("utf8");

export function encodeConfirmationCookie(t: ConfirmationCookie): string {
  return [t.token, b64(t.email), ...(t.name ? [b64(t.name)] : [])].join(".");
}

export function decodeConfirmationCookie(v: string): ConfirmationCookie | null {
  const [token, enc, encName] = v.split(".");
  if (!token || !enc) return null;
  const email = unb64(enc);
  if (!email.includes("@") || email.length > 254) return null;
  const name = encName ? unb64(encName).trim() : "";
  return name.length >= 2 && name.length <= 120 && !hasControlChars(name) ? { token, email, name } : { token, email };
}
