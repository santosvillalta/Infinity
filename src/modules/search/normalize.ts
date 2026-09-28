/**
 * NORMALIZAÇÃO DA CONSULTA (24B.2.5) — pura, determinística e testável. Mesma função para a consulta e para o texto
 * do catálogo (nome, categoria, marca), senão a comparação não é justa.
 *
 * Regras seguras (valem sempre): Unicode NFKD sem acentos, minúsculas, sem caracteres de controle, separadores
 * (hífen, underline, barra, pontuação) viram espaço, espaços repetidos somem.
 * Regras CONTEXTUAIS (só no padrão conhecido): pitch de LED — "P3.9", "p3,9", "p 3.9", "p3 9" e "P39" → "p3.9".
 *   "P39" só vira 3.9 porque 39 mm não é pitch de painel (faixa real ≤ 20 mm); "P10" continua 10.
 *   Fora do padrão "p+número", "3.9" continua "3.9" e "39" continua "39": nunca são tratados como iguais.
 * Códigos (SKU/modelo): forma canônica só com letras e dígitos em maiúsculas — "mrv 208", "MRV-208" → "MRV208".
 */

const PITCH_MAX = 20;

/** Texto dobrado: sem acento, minúsculo, sem controle, separadores → espaço (pontos entre dígitos ficam). */
export function foldText(raw: string | null | undefined): string {
  return String(raw ?? "")
    .normalize("NFKD").replace(/\p{M}+/gu, "")
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, " ")
    .toLowerCase()
    .replace(/(\d)[.,](\d)/g, "$1\u0001$2")          // protege decimal (3.9 / 3,9) antes de tirar a pontuação
    .replace(/[^\p{L}\p{N}\u0001]+/gu, " ")
    .replace(/\u0001/g, ".")
    .replace(/\s+/g, " ").trim();
}

/** Aplica a regra contextual de pitch sobre texto já dobrado. */
export function normalizePitch(folded: string): string {
  return folded
    .replace(/\bp\s?(\d{1,2})\.(\d)\b/g, "p$1.$2")                                   // p3.9 / p 3.9
    .replace(/\bp\s?(\d) (\d)\b/g, "p$1.$2")                                           // p3 9
    .replace(/\bp\s?(\d)(\d)\b/g, (_m, a: string, b: string) => (Number(`${a}${b}`) > PITCH_MAX ? `p${a}.${b}` : `p${a}${b}`))  // p39 → p3.9 ; p10 → p10
    .replace(/\bp (\d{1,2})\b/g, "p$1");                                               // p 10 → p10
}

/** Texto do catálogo/consulta pronto para comparar: dobrado + pitch contextual. */
export const searchText = (raw: string | null | undefined) => normalizePitch(foldText(raw));

export const tokenize = (normalized: string) => normalized.split(" ").filter(Boolean);

/** Forma canônica de código: só letras e dígitos, maiúsculas, sem acento. */
export function canonicalCode(raw: string | null | undefined): string {
  return String(raw ?? "").normalize("NFKD").replace(/\p{M}+/gu, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Pitch em mm de um token "p3.9"/"p10" (faixa real de painéis), ou null. */
export function pitchOfToken(token: string): number | null {
  const m = /^p(\d{1,2}(?:\.\d)?)$/.exec(token);
  if (!m) return null;
  const v = Number(m[1]);
  return v >= 0.5 && v <= PITCH_MAX ? v : null;
}

/** Modelos citados num texto do catálogo (nome ou SKU): "Novastar MRV208-N" → ["MRV208N"]; "RCV-DH7508" → ["RCVDH7508", "DH7508"]. */
export function modelTokens(raw: string | null | undefined): string[] {
  const out = new Set<string>();
  const text = String(raw ?? "").normalize("NFKD").replace(/\p{M}+/gu, "").toUpperCase();
  // letras+dígitos com separador opcional no meio/fim (MRV208-N, DH7508, A8S-PRO)
  for (const m of text.matchAll(/\b([A-Z]{1,6}[- ]?\d{2,6}(?:[- ]?[A-Z0-9]{1,4})?)\b/g)) {
    const c = canonicalCode(m[1]);
    if (/[A-Z]/.test(c) && /\d/.test(c) && c.length >= 4 && !/^P\d{1,2}$/.test(c)) out.add(c);
  }
  // SKU com segmentos: cada segmento com letra+dígito também é modelo (RCV-MRV208N → MRV208N)
  for (const seg of text.split(/[-/ ]/)) { const c = canonicalCode(seg); if (c.length >= 4 && /[A-Z]/.test(c) && /\d/.test(c) && !/^P\d/.test(c)) out.add(c); }
  return [...out];
}

const PROBLEM = /\b(nao acende|nao liga|apagad[oa]|molhou|molhad[oa]|queimou|queimad[oa]|defeito|piscando|pisca|travando|travou|sem imagem|nao funciona|parou de funcionar|metade|faixa apagada|conserto|consertar|reparo|manutencao|arrumar)\b/;

export type NormalizedQuery = {
  /** texto mostrado de volta ao cliente (limpo de controle, sem alteração de sentido) */
  display: string;
  /** texto normalizado (dobrado + pitch) — chave de comparação e de agregação */
  normalized: string;
  tokens: string[];
  /** forma canônica para comparar com SKU/modelo/GTIN */
  code: string;
  /** parece código de produto (letras+dígitos, poucas palavras) ou GTIN (só dígitos, 8–14) */
  codeLike: boolean;
  /** pitch pedido explicitamente (p3.9), ou null */
  pitch: number | null;
  /** frase que parece descrever um PROBLEMA ("painel não acende") — sinal para manutenção, não nome de produto */
  problemLike: boolean;
};

export function normalizeQuery(raw: string | null | undefined, maxLength = 80): NormalizedQuery {
  const display = Array.from(String(raw ?? ""), (ch) => { const c = ch.charCodeAt(0); return c < 32 || c === 127 ? " " : ch; }).join("").replace(/\s+/g, " ").trim().slice(0, maxLength);
  const normalized = searchText(display);
  const tokens = tokenize(normalized);
  const pitchTok = tokens.map(pitchOfToken).find((v) => v != null) ?? null;
  const code = canonicalCode(display);
  // código = um token letra+dígito ("MRV208", "RCV-DH7508" vira 2 tokens curtos) ou trechos curtos de um código digitado
  // com espaço/hífen ("mrv 208", "MRV-208-N"): toda palavra sem dígito tem no máximo 4 letras. Pitch nunca é código.
  // Assim "modlo p39" ou "fonte 12v" continuam TEXTO (com tolerância a erro), e não viram busca exata por código.
  const hasPitch = tokens.some((t) => pitchOfToken(t) != null);
  const shortPieces = tokens.every((t) => /\d/.test(t) || t.length <= 4);
  const alnum = (/[A-Z]/.test(code) && /\d/.test(code)) || /^\d{8,14}$/.test(code);
  // uma palavra só (SKU com hífen: "PIX-P39-1000", "RCV-MRV208N") é código mesmo contendo um trecho de pitch; "P39" sozinho é pitch
  const oneWord = display.length > 0 && !/\s/.test(display) && !/^p[\s.,-]?\d{1,2}(?:[.,]\d)?$/i.test(display);
  const codeLike = code.length >= 4 && code.length <= 30 && alnum
    && ((oneWord && tokens.length > 1) || (!hasPitch && tokens.length > 0 && tokens.length <= 3 && shortPieces));
  return { display, normalized, tokens, code, codeLike, pitch: pitchTok, problemLike: tokens.length >= 2 && PROBLEM.test(normalized) };
}

/** Distância de Damerau-Levenshtein (transposição conta 1) — para "você quis dizer" em códigos curtos. */
export function damerau(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

/** Similaridade por trigramas (mesma ideia do pg_trgm), para ranking/sugestão em memória sobre poucos candidatos. */
export function trigramSimilarity(a: string, b: string): number {
  const grams = (s: string) => { const set = new Set<string>(); for (const w of s.split(" ").filter(Boolean)) { const p = `  ${w} `; for (let i = 0; i < p.length - 2; i++) set.add(p.slice(i, i + 3)); } return set; };
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Melhor similaridade de um termo com QUALQUER palavra (ou par de palavras) de um texto — "recptora" × "placas receptoras". */
export function wordSimilarity(term: string, text: string): number {
  const words = tokenize(text);
  let best = 0;
  for (let i = 0; i < words.length; i++) {
    best = Math.max(best, trigramSimilarity(term, words[i]));
    if (i + 1 < words.length) best = Math.max(best, trigramSimilarity(term, `${words[i]} ${words[i + 1]}`));
  }
  return best;
}
