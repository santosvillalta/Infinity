/**
 * Guias: formato e validação (sem banco). O guia é uma lista de blocos prontos, sem HTML e sem campo de endereço livre: link é sempre um destino
 * da loja escolhido por identificador. Regras: docs/03-funcionalidades/GUIAS.md.
 */
import { z } from "zod";
import { GUIDE_TEXT_DEFAULTS, guideLimits as G, type GuideTexts } from "@config/guides";

const HTML = /<\/|<[a-z!?]/i;
const textOf = (min: number) => (max: number) => z.string().trim().min(min).max(max).refine((s) => !HTML.test(s), "Sem marcação HTML.");
const text = textOf(1);
export const guideSlugSchema = z.string().max(G.slug).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** `id` vazio = destino que não existia quando o rascunho foi gravado: o link não sai. */
const target = z.discriminatedUnion("type", [
  z.object({ type: z.literal("category"), id: z.string().max(40) }),
  z.object({ type: z.literal("product"), id: z.string().max(40) }),
  z.object({ type: z.literal("guide"), id: z.string().max(40) }),
  z.object({ type: z.literal("maintenance") }),
  z.object({ type: z.literal("whatsapp") }),
]);
export type GuideTarget = z.infer<typeof target>;

/**
 * "Confira antes de publicar": pergunta ao dono; `sentence` = frase opcional que só entra se o dono pedir. A resposta (`answer`, quem e quando)
 * é gravada só pelo servidor; "conferido" é `answer: "sim"` — `done` sozinho não vale.
 */
const check = z.object({
  id: z.string().max(10), question: text(300), done: z.boolean(), sentence: text(500).optional(),
  answer: z.enum(["sim", "nao"]).optional(), answeredBy: z.string().max(40).optional(), answeredAt: z.string().max(40).optional(),
  seen: z.string().max(16).optional(),                                       // marca do texto que foi respondido (textMark)
});
export type GuideCheck = z.infer<typeof check>;
export const isConfirmed = (c: GuideCheck) => c.done && c.answer === "sim";

// r266 B-1: a resposta é sobre um texto. A tela e o servidor usam as MESMAS contas abaixo.
type Written = { title: string; answer: string; blocks: unknown[] };
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const canon = (v: unknown): string => typeof v === "string" ? flat(v)
  : Array.isArray(v) ? `[${v.map(canon).join("\u0001")}]`
    : v && typeof v === "object" ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${k}:${canon(x)}`).join("\u0001")}}`
      : String(v);

/** Marca curta do título, da resposta curta e dos blocos (não é segurança: só diz se o texto mudou). */
export function textMark(d: Written): string {
  let h = 0x811c9dc5;
  for (const ch of canon([d.title, d.answer, d.blocks])) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** A frase opcional está no texto da página (resposta curta ou algum bloco)? */
export function hasSentence(d: Written, sentence: string): boolean {
  const wanted = flat(sentence);
  const walk = (v: unknown): boolean => typeof v === "string" ? flat(v).includes(wanted)
    : Array.isArray(v) ? v.some(walk) : !!v && typeof v === "object" && Object.values(v).some(walk);
  return walk([d.answer, d.blocks]);
}

/** Frase que entrou ou saiu do texto apaga a resposta daquele item: o "Sim" era sobre o outro texto. Os outros itens não mudam. */
export function reconcileChecks(checks: GuideCheck[], before: Written, after: Written): GuideCheck[] {
  return checks.map((c) => {
    if (!c.sentence || hasSentence(before, c.sentence) === hasSentence(after, c.sentence)) return c;
    return { id: c.id, question: c.question, sentence: c.sentence, done: false };
  });
}

/** `min` = 1 para publicar (e para a loja ler); 0 no rascunho, que pode ficar incompleto. HTML e limites máximos valem sempre. */
function docSchema(min: 0 | 1) {
  const t = textOf(min);
  const button = z.object({ label: t(G.buttonLabel), target });
  const block = z.discriminatedUnion("type", [
    z.object({ type: z.literal("heading"), text: t(G.heading) }),
    z.object({ type: z.literal("paragraph"), text: t(G.paragraph), muted: z.boolean().optional() }),
    z.object({ type: z.literal("list"), ordered: z.boolean(), items: z.array(t(G.item)).min(min).max(G.items) }),
    z.object({ type: z.literal("table"), head: z.array(t(G.tableHead)).min(2).max(G.columns), rows: z.array(z.array(t(G.tableCell)).min(2).max(G.columns)).min(min).max(G.rows) }),
    z.object({ type: z.literal("notice"), tone: z.enum(["warn", "info"]), title: t(G.heading), text: t(G.noticeText).optional(), items: z.array(t(G.item)).max(G.noticeItems).optional(), button: button.optional() }),
    z.object({ type: z.literal("cta"), title: t(G.heading), text: t(G.noticeText), button }),
    z.object({ type: z.literal("links"), title: t(G.heading), items: z.array(button).min(min).max(G.links) }),
    z.object({ type: z.literal("dots"), caption: t(G.caption), figures: z.array(z.object({ label: t(G.figureLabel), spacing: z.enum(["close", "wide"]) })).min(1).max(2) }),
  ]);
  return z.object({
    kind: z.enum(["defeito", "peca"]),
    crumb: t(G.crumb), title: text(G.title), cardTitle: t(G.title), cardSummary: t(G.cardSummary),
    seoTitle: t(G.seoTitle), seoDescription: t(G.seoDescription), slug: guideSlugSchema,
    answer: t(G.answer),
    blocks: z.array(block).max(G.blocks)
      .refine((b) => b.reduce((n, x) => n + (x.type === "links" ? x.items.length : 0), 0) <= G.links, `No máximo ${G.links} links por guia.`)
      .refine((b) => b.every((x) => x.type !== "table" || x.rows.every((r) => r.length === x.head.length)), "Cada linha da tabela precisa do mesmo número de colunas."),
    checks: z.array(check).max(G.checks),
    /** Mostrar na página de Manutenção (ausente = sim). */
    maintenance: z.boolean().optional(),
  });
}
export const guideDocSchema = docSchema(1);
export const guideDraftSchema = docSchema(0);
export type GuideDoc = z.infer<typeof guideDocSchema>;
export type GuideBlock = GuideDoc["blocks"][number];

export function parseGuide(value: unknown): GuideDoc | null {
  const r = guideDocSchema.safeParse(value);
  return r.success ? r.data : null;
}

const FIELDS: Record<string, string> = {
  crumb: "Nome curto", title: "Título da página", cardTitle: "Título do cartão", cardSummary: "Resumo do cartão", seoTitle: "Título no Google",
  seoDescription: "Descrição no Google", slug: "Endereço do guia", answer: "Resposta curta", blocks: "Conteúdo", checks: "Conferência", kind: "Tipo",
};
export const BLOCK_NAMES: Record<GuideBlock["type"], string> = {
  heading: "Subtítulo", paragraph: "Parágrafo", list: "Lista", table: "Tabela", notice: "Aviso", cta: "Chamada com botão", links: "Links", dots: "Desenho dos pontos",
};

/** Erro do esquema em frase para o dono ("Bloco 3 (Lista): há um campo vazio."). */
export function describeIssue(issue: z.ZodIssue, value: unknown): string {
  const [root, index] = issue.path;
  const type = root === "blocks" && typeof index === "number" ? (value as { blocks?: { type?: GuideBlock["type"] }[] } | null)?.blocks?.[index]?.type : undefined;
  const where = typeof index === "number" && root === "blocks" ? `Bloco ${index + 1}${type && BLOCK_NAMES[type] ? ` (${BLOCK_NAMES[type]})` : ""}` : FIELDS[String(root)] ?? "Guia";
  const what = issue.code === "custom" ? issue.message
    : issue.code === "too_small" ? (issue.type === "string" ? "há um campo vazio." : "precisa de pelo menos um item.")
      : issue.code === "too_big" ? "passou do limite de tamanho."
        : issue.code === "invalid_string" ? "use só letras minúsculas sem acento, números e hífen." : "valor inválido.";
  return `${where}: ${what}`;
}

/** O que impede publicar (lista vazia = pode). */
export function publishProblems(value: unknown): string[] {
  const r = guideDocSchema.safeParse(value);
  if (!r.success) return r.error.issues.map((i) => describeIssue(i, value));
  return r.data.checks.filter((c) => !isConfirmed(c))
    .map((c) => (c.answer === "nao" ? `Você marcou “Não” em: ${c.question} Mude o texto e responda de novo.` : `Confira antes de publicar: ${c.question}`));
}

export type ResolvedLink = { label: string; href: string };
export type ResolvedBlock =
  | Exclude<GuideBlock, { type: "notice" | "cta" | "links" }>
  | (Omit<Extract<GuideBlock, { type: "notice" }>, "button"> & { button: ResolvedLink | null })
  | (Omit<Extract<GuideBlock, { type: "cta" }>, "button"> & { button: ResolvedLink | null })
  | { type: "links"; title: string; items: ResolvedLink[] };

export const targetsOf = (b: GuideBlock): GuideTarget[] =>
  b.type === "links" ? b.items.map((i) => i.target) : b.type === "cta" || b.type === "notice" ? (b.button ? [b.button.target] : []) : [];

/** Blocos prontos para desenhar. Destino sem endereço = o link ou botão some. Uma regra só para a loja e para a prévia do painel. */
export function linkBlocks(blocks: GuideBlock[], href: (t: GuideTarget) => string | null): ResolvedBlock[] {
  const link = (b: { label: string; target: GuideTarget } | undefined): ResolvedLink | null => {
    const to = b ? href(b.target) : null;
    return b && to ? { label: b.label, href: to } : null;
  };
  return blocks.map((b): ResolvedBlock => {
    if (b.type === "links") return { type: "links", title: b.title, items: b.items.map(link).filter((l): l is ResolvedLink => l !== null) };
    if (b.type === "cta" || b.type === "notice") return { ...b, button: link(b.button) };
    return b;
  });
}

export type InlinePart = { text: string; bold?: true; code?: true };
/** `*negrito*` e `` `código` ``; o resto é texto puro. */
export function inlineParts(value: string): InlinePart[] {
  return value.split(/(\*[^*\s](?:[^*]*[^*\s])?\*|`[^`]+`)/).filter(Boolean).map((p) =>
    p.length > 2 && p.startsWith("*") && p.endsWith("*") ? { text: p.slice(1, -1), bold: true }
      : p.length > 2 && p.startsWith("`") && p.endsWith("`") ? { text: p.slice(1, -1), code: true }
        : { text: p });
}

const categoryLine = z.object({ categories: z.array(z.string().max(80)).min(1).max(10), guideId: z.string().max(40), lead: text(120), link: text(120) });
export const guideTextsSchema = z.object({
  listEyebrow: text(40), listTitle: text(90), listIntro: text(400), listSeoTitle: text(60), listSeoDescription: text(155),
  ctaTitle: text(120), ctaText: text(300), ctaButton: text(60), maintenanceTitle: text(90), footerLabel: text(30),
  answerLabel: text(30), readLabel: text(30), othersTitle: text(60), categoryLines: z.array(categoryLine).max(20),
}).partial();

/** Textos salvos no painel por cima dos padrões; salvo estragado = padrões. */
export function resolveGuideTexts(stored: unknown): GuideTexts {
  const r = guideTextsSchema.safeParse(stored ?? {});
  return r.success ? { ...GUIDE_TEXT_DEFAULTS, ...r.data } : GUIDE_TEXT_DEFAULTS;
}
