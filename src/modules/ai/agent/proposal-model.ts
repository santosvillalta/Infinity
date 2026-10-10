/**
 * PROPOSTAS — regras PURAS do Bloco 1 (sem banco): forma canônica + fingerprint, e datas EXPLÍCITAS de promoção no fuso
 * da loja. Testado em `__tests__/proposal-model.test.ts`.
 *  - Fingerprint = sha256 do JSON CANÔNICO (chaves ordenadas em todos os níveis): a ordem incidental das propriedades
 *    nunca muda a impressão. Identifica o CONTEÚDO da proposta; não autoriza nada.
 *  - Datas: só valem datas e horas que o USUÁRIO escreveu por extenso (dd/mm/aaaa hh:mm). "Por cinco dias", "até o fim
 *    de semana", "amanhã" etc. NÃO são interpretados (não há regra aprovada): o servidor pergunta.
 */
import { createHash } from "node:crypto";

export const STORE_TZ = "America/Sao_Paulo";
/** Fuso fixo da loja: o Brasil não tem horário de verão desde 2019 (mesma convenção de `budget.ts`). */
const SP_OFFSET = "-03:00";

/** JSON canônico: objetos com chaves em ordem, `undefined` omitido, Date → ISO. Arrays mantêm a ordem (ela é dado). */
export function canonicalJson(v: unknown): string {
  const norm = (x: unknown): unknown => {
    if (x instanceof Date) return x.toISOString();
    if (Array.isArray(x)) return x.map((y) => (y === undefined ? null : norm(y)));
    if (x && typeof x === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(x as Record<string, unknown>).sort()) { const val = (x as Record<string, unknown>)[k]; if (val !== undefined) out[k] = norm(val); }
      return out;
    }
    if (typeof x === "number" && !Number.isFinite(x)) return null;
    return x;
  };
  return JSON.stringify(norm(v));
}

export function proposalFingerprint(p: { tool: string; toolVersion: number; targets: unknown; params: unknown; observed: unknown }): string {
  return createHash("sha256").update(canonicalJson({ tool: p.tool, toolVersion: p.toolVersion, targets: p.targets, params: p.params, observed: p.observed })).digest("hex");
}

// ------------------------------------------------------------------ datas explícitas (fuso da loja)
/** "AAAA-MM-DDTHH:mm" no horário da loja. */
export type LocalDateTime = string;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Data/hora LOCAL válida? (31/02, 24:00, 13º mês → não) */
export function isValidLocal(s: string): s is LocalDateTime {
  const m = LOCAL_RE.exec(s); if (!m) return false;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || y < 2000 || y > 2100) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
export const localToDate = (s: LocalDateTime) => new Date(`${s}:00${SP_OFFSET}`);
export function dateToLocal(d: Date): LocalDateTime {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** "12/10/2026 00:00" */
export const fmtLocal = (s: LocalDateTime) => { const m = LOCAL_RE.exec(s)!; return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`; };
/** Data/hora no fuso da loja, como texto da prévia ("12/10/2026 00:00"). */
export const fmtStore = (d: Date) => fmtLocal(dateToLocal(d));

/**
 * Datas e horas escritas por extenso nos textos: dia/mês/ANO + hora (hh:mm, hhhmm ou hhh). Sem ano ou sem hora ⇒ não
 * conta (o ano na virada do ano e o horário de início/fim são justamente o que é ambíguo).
 */
export function explicitDateTimes(texts: string[]): Set<LocalDateTime> {
  const out = new Set<LocalDateTime>();
  const re = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*,)?\s*(?:(?:às|as|a partir das|até as|até às|ate as)\s*)?(\d{1,2})(?::(\d{2})|h(\d{2})?\b)/gi;
  for (const t of texts) for (const m of t.matchAll(re)) {
    const s = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T${m[4].padStart(2, "0")}:${(m[5] ?? m[6] ?? "00").padStart(2, "0")}`;
    if (isValidLocal(s)) out.add(s);
  }
  return out;
}

/** Expressões de prazo RELATIVO que não têm regra aprovada (só para explicar a pergunta de esclarecimento). */
const RELATIVE = /\b(?:\d+|um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta)\s+(?:dias?|semanas?|horas?|meses?)\b|\b(?:fim|final) de semana\b|\bsemana que vem\b|\bpr[oó]xim[oa]s?\s+(?:semana|m[eê]s|dias?)\b|\bamanh(?:a\b|ã)|\bat[eé] (?:segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)\b/i;
export const hasRelativePeriod = (text: string) => RELATIVE.test(text);

// ------------------------------------------------------------------ evidência no texto do usuário (revisão do PR #19)
/**
 * Os argumentos que o MODELO devolve não são confiáveis: cada valor que muda a proposta (quantidade, motivo, SKU,
 * percentual, margem mínima, nome…) precisa aparecer no que o PRÓPRIO usuário escreveu (pergunta atual + perguntas
 * anteriores da conversa que ele ainda pode ver). Não é um parser de linguagem natural: só CONFERE um valor proposto.
 */
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const NUM = /(?<![\w.,/:-])(\d{1,3}(?:\.\d{3})+|\d+)(?![\w%/:-]|[.,]\d)(?!\s*(?:%|por cento))/gi;
/** inteiro escrito como NÚMERO solto (não parte de SKU, data, hora ou percentual): "10", "1.000" */
export function saidInteger(texts: string[], n: number): boolean {
  return texts.some((t) => [...t.matchAll(NUM)].some((m) => Number(m[1].replace(/\./g, "")) === n));
}
/** trecho escrito pelo usuário (sem diferenciar maiúsculas, acentos e espaços) */
export function saidText(texts: string[], s: string): boolean {
  const v = fold(s); return v.length >= 2 && texts.some((t) => fold(t).includes(v));
}
/** código (SKU) escrito como palavra inteira */
export function saidCode(texts: string[], code: string): boolean {
  const c = code.trim().toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !!c && texts.some((t) => new RegExp(`(?<![A-Z0-9-])${c}(?![A-Z0-9-])`, "i").test(t));
}
const MARGIN = /margem\s+(?:de\s+contribui\S*\s+)?(?:m[ií]nima|de\s+no\s+m[ií]nimo|no\s+m[ií]nimo|m[ií]n\.?)\s*(?:de\s*)?(\d{1,2})\s*(?:%|por cento)/gi;
/** margens mínimas pedidas por extenso ("margem mínima de 25%") */
export function requestedMinMargins(texts: string[]): Set<number> {
  return new Set(texts.flatMap((t) => [...t.matchAll(MARGIN)].map((m) => Number(m[1]))));
}
/** percentual de DESCONTO escrito ("8%", "8 por cento") — o percentual de uma margem pedida não conta */
export function saidDiscountPercent(texts: string[], n: number): boolean {
  return texts.some((t) => [...t.matchAll(/(?<![\w.,])(\d{1,2})\s*(?:%|por cento)/gi)]
    .some((m) => Number(m[1]) === n && !/margem/i.test(t.slice(Math.max(0, m.index! - 45), m.index!))));
}

/** Duração legível entre duas datas ("4 dias, 23 h e 59 min"). */
export function fmtDuration(from: Date, to: Date): string {
  let min = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  const d = Math.floor(min / 1440); min -= d * 1440; const h = Math.floor(min / 60); min -= h * 60;
  const parts = [d ? `${d} dia${d > 1 ? "s" : ""}` : "", h ? `${h} h` : "", min ? `${min} min` : ""].filter(Boolean);
  return parts.length ? parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}` : parts[0] : "0 min";
}
