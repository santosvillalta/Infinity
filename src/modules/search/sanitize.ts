/**
 * CONSULTA → ANALYTICS (24B.2.5). Antes de gravar a consulta de alguém, tirar o que for claramente pessoal.
 * Regras ESPECÍFICAS (nunca "apagar números"): códigos técnicos como MRV208, DH7508, P3.9 e GTIN válido continuam.
 *  - e-mail → [email]
 *  - CPF (com ou sem máscara) e CNPJ → [documento]
 *  - telefone brasileiro (10–13 dígitos, com ou sem DDI/DDD/máscara) → [telefone]
 *  - qualquer sequência de 9+ dígitos que não seja GTIN com dígito verificador válido → [numero]
 *  - URL → [link]
 * Depois: normalização da busca (sem acento, minúsculas) e teto de tamanho. Nunca junto com IP.
 */
import { normalizeQuery } from "./normalize";

const EMAIL = /[^\s@]{1,64}@[^\s@]{1,255}\.[a-z]{2,}/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const CPF_MASK = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const CNPJ_MASK = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;
// telefone com máscara/espaços: (11) 98888-7777, +55 11 98888 7777, 11 988887777
const PHONE_MASK = /(?:\+?55[\s.-]?)?\(?\b\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}\b/g;

/** GTIN-8/12/13/14 com dígito verificador válido (código de barras de produto, não é dado pessoal). */
export function validGtin(d: string): boolean {
  if (![8, 12, 13, 14].includes(d.length) || !/^\d+$/.test(d)) return false;
  const nums = d.split("").map(Number); const check = nums.pop()!;
  const sum = nums.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export type SanitizedQuery = { query: string; redacted: boolean };

// marcador que sobrevive à normalização (só letras) e não colide com texto real; vira "[tipo]" no fim
const mark = (kind: string) => ` qxredactedx${kind} `;

export function sanitizeQueryForAnalytics(raw: string | null | undefined, maxLength = 80): SanitizedQuery {
  const before = String(raw ?? "").slice(0, 500);
  let s = before.replace(URL_RE, mark("link")).replace(EMAIL, mark("email")).replace(CNPJ_MASK, mark("documento")).replace(CPF_MASK, mark("documento"));
  s = s.replace(PHONE_MASK, mark("telefone"));
  s = s.replace(/\d{9,}/g, (m) => (validGtin(m) ? m : mark("numero")));
  const redacted = s !== before;
  const q = normalizeQuery(s, 400).normalized.replace(/qxredactedx(link|email|documento|telefone|numero)/g, "[$1]");
  return { query: q.slice(0, maxLength).trim(), redacted };
}
