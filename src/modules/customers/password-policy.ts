/**
 * Política de senha do CLIENTE (24B.2). Diferente da do painel (14+ e 3 tipos, em runtime-guard) de propósito:
 * aqui vale comprimento e qualidade, sem regras de composição — frases ("minha bancada de celular") são bem-vindas.
 *  - 10 a 128 caracteres (contados como caracteres, não bytes; espaços valem);
 *  - recusa senhas óbvias: lista de senhas comuns, sequências/repetições, poucos caracteres distintos, o próprio e-mail.
 * Função pura: não registra nada. Devolve a mensagem em português ou null.
 */
import { customerAccount } from "@config/customer-account";
import { KNOWN_WEAK_PASSWORDS } from "@/modules/ops/readiness";

const { minLength, maxLength } = customerAccount.password;

// comparadas sem espaços, sem acento e em minúsculas
const COMMON = new Set([
  ...KNOWN_WEAK_PASSWORDS,
  "1234567890", "12345678910", "0123456789", "0987654321", "1111111111", "123123123123", "147258369", "1q2w3e4r5t", "1qaz2wsx3edc",
  "qwertyuiop", "qwerty1234", "qwerty123456", "asdfghjkl", "asdfghjklç", "zxcvbnm123", "abcdefghij", "abc1234567", "abcd123456",
  "password123", "password1234", "passw0rd123", "iloveyou123", "senha12345", "senha123456", "senhasenha", "minhasenha", "minhasenha123",
  "mudar123456", "trocar123456", "admin12345", "administrador", "infinity123", "infinity2026", "infinitystore", "brasil2026",
  "brasil12345", "flamengo123", "corinthians", "palmeiras123", "saopaulo123", "gremio12345", "vasco123456", "botafogo123",
  "aaaaaaaaaa", "qazwsxedcrfv", "princesa123", "chocolate123", "batman12345", "superman123", "naruto12345", "celular123",
]);

const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "");

/** Cada caractere é o anterior ±1 (abcdef…, 987654…) ou um bloco curto repetido (abcabcabc, 12121212). */
function isPattern(p: string): boolean {
  const cps = [...p].map((c) => c.codePointAt(0) ?? 0);
  const diffs = cps.slice(1).map((c, i) => c - cps[i]!);
  if (diffs.every((d) => d === 1) || diffs.every((d) => d === -1)) return true;
  for (let size = 1; size <= 4; size++) {
    const block = p.slice(0, size);
    if (block && block.repeat(Math.ceil(p.length / size)).slice(0, p.length) === p) return true;
  }
  return false;
}

export function customerPasswordError(password: unknown, ctx: { email?: string | null } = {}): string | null {
  const p = typeof password === "string" ? password : "";
  const length = [...p].length;
  if (length < minLength) return `Use pelo menos ${minLength} caracteres. Uma frase com algumas palavras funciona bem.`;
  if (length > maxLength) return `A senha pode ter no máximo ${maxLength} caracteres.`;
  const n = normalize(p);
  const email = (ctx.email ?? "").trim().toLowerCase();
  const local = email.split("@")[0] ?? "";
  if (email && (n.includes(normalize(email)) || (local.length >= 4 && n.includes(normalize(local)))))
    return "A senha não pode conter o seu e-mail.";
  if (COMMON.has(n) || new Set(n).size < 4 || isPattern(n)) return "Essa senha é fácil de adivinhar. Tente uma frase com algumas palavras.";
  return null;
}
