/**
 * Checagem automática do texto que vai ao PÚBLICO (pergunta e avaliação) — desenho §4. Recusa no envio: telefone (e "zap"/"whats"),
 * e-mail (e "arroba … ponto com"), @usuário, CPF/CNPJ, link e palavrão. O que escapar fica com a moderação humana.
 * PURA e LINEAR (V-52): só varredura por caractere/palavra e expressões sem quantificador sobre alternativas que se sobrepõem.
 */
import { PROFANITY } from "@config/product-feedback";

export type TextFlag = "phone" | "email" | "handle" | "document" | "link" | "profanity";
const PROFANE = new Set<string>(PROFANITY);
const PHONE_WORDS = new Set(["zap", "zapzap", "whats", "whatsapp", "wpp", "watsap", "uats"]);
const TLD = /^(com|br|net|org|io|me|app|shop|store|info|biz|co|online|site|xyz)$/;
const CPF = /\d{3}\.\d{3}\.\d{3}-\d{2}/;
const CNPJ = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/;
/** entrada já limitada pelo serviço; aqui só uma trava a mais contra texto gigante */
const MAX_SCAN = 6000;

/** minúsculas e sem acento (para comparar palavras) */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const isDigit = (ch: string | undefined) => ch !== undefined && ch >= "0" && ch <= "9";

/**
 * Sequências de dígitos com separadores de telefone/documento: para cada uma, os grupos de dígitos (entre separadores). Letra parecida com
 * número (o, i, l) ENTRE dois dígitos conta como dígito ("11o98765o4321" — r175). Com `slash`, a barra também continua a sequência.
 */
function digitRuns(s: string, slash = false): number[][] {
  const seps = slash ? " .-()+/" : " .-()+";
  const runs: number[][] = []; let groups: number[] = []; let cur = 0;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k]!;
    if (isDigit(ch) || ("oil".includes(ch) && isDigit(s[k - 1]) && isDigit(s[k + 1]))) { cur++; continue; }
    // M-1 da revisão do #171: "/" NÃO continua a sequência normal — data (30/10/2026) e medida (1000/1000) usam barra.
    // O CNPJ com barra tem regex própria (CNPJ).
    // M-1 da revisão do #180: separadores SEGUIDOS ("11 - 98765", espaço duplo, ") ") continuam a sequência, sem criar grupo vazio
    if (seps.includes(ch) && (cur || groups.length)) { if (cur) { groups.push(cur); cur = 0; } continue; }
    if (cur) groups.push(cur);
    if (groups.length) runs.push(groups);
    groups = []; cur = 0;
  }
  if (cur) groups.push(cur);
  if (groups.length) runs.push(groups);
  return runs;
}
const total = (g: number[]) => g.reduce((a, b) => a + b, 0);

function isLinkToken(tok: string): boolean {
  if (tok.startsWith("http:") || tok.startsWith("https:") || tok.startsWith("www.")) return true;
  const host = tok.split("/")[0]!.replace(/[.,;:!?)]+$/, "");
  const parts = host.split(".");
  return parts.length >= 2 && parts.every((p) => /^[a-z0-9-]+$/.test(p)) && /[a-z]/.test(parts[0]!) && TLD.test(parts[parts.length - 1]!);
}

export function guardPublicText(raw: string): { flags: TextFlag[]; message: string | null } {
  const text = fold(raw.slice(0, MAX_SCAN));
  const flags = new Set<TextFlag>();
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  const wordSet = new Set(words);
  // telefone: 8+ dígitos numa sequência (com espaço, ponto, traço, parênteses, +) — exceto quando é documento com a palavra cpf/cnpj
  const docWord = wordSet.has("cpf") || wordSet.has("cnpj");
  for (const n of digitRuns(text).map(total)) {
    if (n === 14 || ((n === 11) && docWord)) flags.add("document");
    else if (n >= 8) flags.add("phone");
  }
  // r175: telefone com barra no meio ("11 9876/54321"): 10 ou 11 dígitos — data e medida com barra têm no máximo 8. B-2 da revisão do #176:
  // só quando começa pelo DDD (2 dígitos) ou por 5+ dígitos — "1920/1080 60Hz", "100/100 1000" e "1/2025 10/2025" são medida/data
  if (digitRuns(text, true).some((g) => { const n = total(g); return (n === 10 || (n === 11 && !docWord)) && (g[0] === 2 || g[0]! >= 5); })) flags.add("phone");
  if (CPF.test(text) || CNPJ.test(text)) flags.add("document");
  if (words.some((w) => PHONE_WORDS.has(w))) flags.add("phone");
  // e-mail, @usuário e link: por palavra separada por espaço (linear)
  for (const tok of text.split(/\s+/)) {
    if (!tok) continue;
    const at = tok.indexOf("@");
    if (at > 0 && tok.slice(at + 1).includes(".") && /[a-z0-9]/.test(tok[at + 1] ?? "")) flags.add("email");
    else if (at === 0 && /^@[a-z0-9_.]{2,}/.test(tok)) flags.add("handle");
    if (isLinkToken(tok)) flags.add("link");
  }
  if (wordSet.has("arroba") && (wordSet.has("ponto") || wordSet.has("gmail") || wordSet.has("hotmail") || wordSet.has("outlook"))) flags.add("email");
  if (words.some((w) => PROFANE.has(w))) flags.add("profanity");
  const list = [...flags];
  return { flags: list, message: messageFor(list) };
}

const WHAT: Record<Exclude<TextFlag, "profanity">, string> = {
  phone: "telefone ou WhatsApp", email: "e-mail", handle: "@usuário de rede social", document: "CPF ou CNPJ", link: "link ou endereço de site",
};

/** Mensagem para o cliente, junto ao botão: o que tirar. Nunca revela a regra interna. */
function messageFor(flags: TextFlag[]): string | null {
  if (!flags.length) return null;
  const items = flags.filter((f): f is Exclude<TextFlag, "profanity"> => f !== "profanity").map((f) => WHAT[f]);
  if (!items.length) return "O texto tem palavras ofensivas. Tire essas palavras para enviar.";
  const list = items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
  return `Parece que o texto tem ${list}. Este texto fica público: tire esses dados para enviar. Para falar em particular, use "Tire sua dúvida sobre este produto".`;
}
