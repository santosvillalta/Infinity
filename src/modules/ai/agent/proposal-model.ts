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
 * desconto, margem mínima, período, nome…) precisa estar VINCULADO à operação ATUAL do usuário. Não é um parser de
 * linguagem natural: o servidor só CONFERE o valor proposto contra os candidatos que o próprio usuário escreveu.
 *  - `current`: a pergunta atual. Se ela traz um valor para o campo, o do modelo TEM de ser esse (vários ⇒ pergunta).
 *  - `chain`: perguntas anteriores que são CONTINUAÇÃO da mesma operação pendente (esclarecimentos imediatamente
 *    anteriores, da mesma ferramenta, que o usuário ainda pode ver; mais recente primeiro). Só completam o que a
 *    pergunta atual não traz — nunca substituem uma instrução atual. Operação encerrada ou diferente não entra.
 */
export type Evidence = { current: string; chain: string[] };
/** ok · conflict (o pedido traz outro valor) · ambiguous (mais de um candidato) · absent (nenhum valor escrito) */
export type Binding = "ok" | "conflict" | "ambiguous" | "absent";
/** Confere um valor contra os candidatos da pergunta atual; só sem candidatos ali recorre à continuação pendente. */
function bindWith<T>(ev: Evidence, cands: (t: string) => Set<T>, accept: (c: Set<T>) => Binding): Binding {
  for (const t of [ev.current, ...ev.chain]) { const c = cands(t); if (c.size) return accept(c); }
  return "absent";
}
const one = <T,>(v: T) => (c: Set<T>): Binding => (c.has(v) ? (c.size === 1 ? "ok" : "ambiguous") : "conflict");
/** frases com o verbo da operação ("Adicione…", "Crie uma promoção…"); nenhuma ⇒ o texto inteiro */
function opSentences(text: string, verb: RegExp): string[] {
  const parts = text.split(/(?<=[.!?;])\s+|\n+/).filter((p) => p.trim());
  const hit = parts.filter((p) => verb.test(fold(p)));
  return hit.length ? hit : [text];
}
/** número NEGADO ("não 100") ou dado como EXEMPLO ("por exemplo 100") não é instrução */
const negated = (s: string, at: number) => /(?:\bnao\b|\bnem\b|\bexemplo\b|\bex\.|\bem vez de\b|\bao inves de\b)[^\d]{0,20}$/.test(fold(s.slice(Math.max(0, at - 40), at)));
const ENTRY_VERB = /\b(adicion|acrescent|entrada|repor|repoe|inclu|lanc|soma|some)/;
const PROMO_VERB = /\b(promoc|desconto)/;
/**
 * quantidades pedidas: TODO número solto da frase da operação (SKU, data, hora e percentual não contam), sem negados
 * nem exemplos — "10 ou 20 unidades" dá dois candidatos (ambíguo ⇒ pergunta), nunca escolhe um deles.
 */
export function quantityCandidates(text: string): Set<number> {
  const out = new Set<number>();
  for (const s of opSentences(text, ENTRY_VERB)) for (const m of s.matchAll(NUM)) if (!negated(s, m.index!)) out.add(Number(m[1].replace(/\./g, "")));
  return out;
}
export const bindQuantity = (ev: Evidence, n: number) => bindWith(ev, quantityCandidates, one(n));
/** códigos (SKU) escritos: depois de "SKU"/"SKUs" ou em MAIÚSCULAS com hífen (RCV-DH7508), sem negados/exemplos */
export function skuCandidates(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\bskus?\s*:?\s*((?:[A-Za-z0-9][A-Za-z0-9-]*)(?:\s*(?:,|\be\b)\s*[A-Za-z0-9][A-Za-z0-9-]*)*)/gi))
    if (!negated(text, m.index!)) for (const c of m[1].split(/\s*(?:,|\be\b)\s*/)) if (/[0-9-]/.test(c) && c.length >= 2) out.add(c.toUpperCase());
  for (const m of text.matchAll(/(?<![A-Za-z0-9-])([A-Z0-9]{2,}(?:-[A-Z0-9]+)+)(?![A-Za-z0-9-])/g)) if (!negated(text, m.index!)) out.add(m[1]);
  return out;
}
export const bindSku = (ev: Evidence, sku: string) => bindWith(ev, skuCandidates, one(sku.trim().toUpperCase()));
/** lista de SKUs de uma promoção: tem de ser EXATAMENTE a lista escrita (nada acrescentado nem retirado) */
export const bindSkuList = (ev: Evidence, skus: string[]) => bindWith(ev, skuCandidates, (c) => {
  const want = new Set(skus.map((s) => s.trim().toUpperCase()));
  return want.size === c.size && [...want].every((s) => c.has(s)) ? "ok" : "conflict";
});
const MARGIN = /margem\s+(?:de\s+contribui\S*\s+)?(?:m[ií]nima|de\s+no\s+m[ií]nimo|no\s+m[ií]nimo|m[ií]n\.?)\s*(?:de\s*)?(\d{1,2})\s*(?:%|por cento)/gi;
/** margens mínimas pedidas por extenso ("margem mínima de 25%"), sem negadas/exemplos */
export function marginCandidates(text: string): Set<number> {
  return new Set([...text.matchAll(MARGIN)].filter((m) => !negated(text, m.index!)).map((m) => Number(m[1])));
}
/** margem: pedida ⇒ o modelo tem de trazer exatamente ela; não pedida ⇒ o modelo não pode inventar uma */
export function bindMargin(ev: Evidence, n: number | null): Binding {
  const b = bindWith(ev, marginCandidates, n == null ? () => "conflict" : one(n));
  return b === "absent" ? (n == null ? "ok" : "absent") : b;
}
/** percentuais de DESCONTO na frase da promoção (o percentual de uma margem pedida não conta), sem negados/exemplos */
export function discountCandidates(text: string): Set<number> {
  const out = new Set<number>();
  for (const s of opSentences(text, PROMO_VERB))
    for (const m of s.matchAll(/(?<![\w.,])(\d{1,2})\s*(?:%|por cento)/gi))
      if (!/margem/i.test(s.slice(Math.max(0, m.index! - 45), m.index!)) && !negated(s, m.index!)) out.add(Number(m[1]));
  return out;
}
export const bindDiscount = (ev: Evidence, n: number) => bindWith(ev, discountCandidates, one(n));
/** período: início e fim têm de estar entre as datas/horas escritas no MESMO texto que define o período */
export const bindPeriod = (ev: Evidence, inicio: LocalDateTime, fim: LocalDateTime) =>
  bindWith(ev, (t) => explicitDateTimes([t]), (c) => (c.has(inicio) && c.has(fim) ? "ok" : "conflict"));
/** texto livre (motivo, nome…): a pergunta atual que fala do campo manda; sem ela, a continuação pendente */
export function bindText(ev: Evidence, value: string, field?: RegExp): Binding {
  for (const t of [ev.current, ...ev.chain]) {
    if (field ? field.test(t) : saidText([t], value)) return saidText([t], value) ? "ok" : "conflict";
  }
  return "absent";
}
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const NUM = /(?<![\w.,/:-])(\d{1,3}(?:\.\d{3})+|\d+)(?![\w%/:-]|[.,]\d)(?!\s*(?:%|por cento))/gi;
/** trecho escrito pelo usuário (sem diferenciar maiúsculas, acentos e espaços) */
export function saidText(texts: string[], s: string): boolean {
  const v = fold(s); return v.length >= 2 && texts.some((t) => fold(t).includes(v));
}
/** código (SKU) escrito como palavra inteira */
export function saidCode(texts: string[], code: string): boolean {
  const c = code.trim().toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !!c && texts.some((t) => new RegExp(`(?<![A-Z0-9-])${c}(?![A-Z0-9-])`, "i").test(t));
}

// ------------------------------------------------------------------ dinheiro (AI-06: proposta de preço)
/**
 * Valor em reais → centavos inteiros, sem adivinhar: "R$ 49,90", "49,90", "1.234,56", "49.90" e 49.9 → 4990/123456;
 * "1.000" (milhar sem decimais) → 100000. Qualquer outra forma ⇒ null (o servidor pergunta).
 */
export function toCents(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 && v < 10_000_000 ? Math.round(v * 100) : null;
  if (typeof v !== "string") return null;
  const t = v.replace(/r\$|reais|real/gi, "").replace(/\s+/g, "").trim();
  let n: number | null = null;
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(t) || /^\d+,\d{1,2}$/.test(t)) n = Number(t.replace(/\./g, "").replace(",", "."));
  else if (/^\d+\.\d{1,2}$/.test(t)) n = Number(t);
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) n = Number(t.replace(/\./g, ""));
  else if (/^\d+$/.test(t)) n = Number(t);
  return n != null && Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) : null;
}
const PRICE_WORD = /\b(pre[cç]o|valor|custar|cobrar|vender por|passar para|para)\b/;
/**
 * Valores em dinheiro ESCRITOS: com "R$", seguidos de "reais", ou com vírgula decimal numa frase que fala de preço.
 * Negados/exemplos não contam. Vários candidatos ⇒ ambíguo (pergunta).
 */
export function moneyCandidates(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/(R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?|\d+\.\d{1,2})(\s*reais)?/gi)) {
    const [, rs, num, reais] = m; const at = m.index!;
    if (negated(text, at)) continue;
    const sentence = fold(text.slice(Math.max(0, at - 60), at));
    if (!rs && !reais && !(num.includes(",") && PRICE_WORD.test(sentence))) continue;
    const c = toCents(num); if (c != null) out.add(c);
  }
  return out;
}
export const bindMoney = (ev: Evidence, cents: number) => bindWith(ev, moneyCandidates, one(cents));

/** Duração legível entre duas datas ("4 dias, 23 h e 59 min"). */
export function fmtDuration(from: Date, to: Date): string {
  let min = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  const d = Math.floor(min / 1440); min -= d * 1440; const h = Math.floor(min / 60); min -= h * 60;
  const parts = [d ? `${d} dia${d > 1 ? "s" : ""}` : "", h ? `${h} h` : "", min ? `${min} min` : ""].filter(Boolean);
  return parts.length ? parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}` : parts[0] : "0 min";
}
