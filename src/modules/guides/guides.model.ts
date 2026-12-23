/**
 * Guias: formato e validação (sem banco). O guia é uma lista de blocos prontos, sem HTML e sem campo de endereço livre: link é sempre um destino
 * da loja escolhido por identificador. Regras: docs/03-funcionalidades/GUIAS.md.
 */
import { z } from "zod";
import { GUIDE_TEXT_DEFAULTS, type GuideTexts } from "@config/guides";

const HTML = /<\/|<[a-z!?]/i;
const text = (max: number) => z.string().trim().min(1).max(max).refine((s) => !HTML.test(s), "Sem marcação HTML.");
export const guideSlugSchema = z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** `id` vazio = destino que não existia quando o rascunho foi gravado: o link não sai. */
const target = z.discriminatedUnion("type", [
  z.object({ type: z.literal("category"), id: z.string().max(40) }),
  z.object({ type: z.literal("product"), id: z.string().max(40) }),
  z.object({ type: z.literal("guide"), id: z.string().max(40) }),
  z.object({ type: z.literal("maintenance") }),
  z.object({ type: z.literal("whatsapp") }),
]);
export type GuideTarget = z.infer<typeof target>;
const button = z.object({ label: text(60), target });

const block = z.discriminatedUnion("type", [
  z.object({ type: z.literal("heading"), text: text(120) }),
  z.object({ type: z.literal("paragraph"), text: text(1200), muted: z.boolean().optional() }),
  z.object({ type: z.literal("list"), ordered: z.boolean(), items: z.array(text(500)).min(1).max(20) }),
  z.object({ type: z.literal("table"), head: z.array(text(60)).min(2).max(6), rows: z.array(z.array(text(300)).min(2).max(6)).min(1).max(15) }),
  z.object({ type: z.literal("notice"), tone: z.enum(["warn", "info"]), title: text(120), text: text(500).optional(), items: z.array(text(500)).max(10).optional(), button: button.optional() }),
  z.object({ type: z.literal("cta"), title: text(120), text: text(500), button }),
  z.object({ type: z.literal("links"), title: text(120), items: z.array(button).min(1).max(12) }),
  z.object({ type: z.literal("dots"), caption: text(160), figures: z.array(z.object({ label: text(20), spacing: z.enum(["close", "wide"]) })).min(1).max(2) }),
]);
export type GuideBlock = z.infer<typeof block>;

/** "Confira antes de publicar": pergunta ao dono; `sentence` = frase opcional que só entra se o dono pedir. */
const check = z.object({ id: z.string().max(10), question: text(300), done: z.boolean(), sentence: text(500).optional() });

export const guideDocSchema = z.object({
  kind: z.enum(["defeito", "peca"]),
  crumb: text(40), title: text(90), cardTitle: text(90), cardSummary: text(200),
  seoTitle: text(60), seoDescription: text(155), slug: guideSlugSchema,
  answer: text(500),
  blocks: z.array(block).max(40)
    .refine((b) => b.reduce((n, x) => n + (x.type === "links" ? x.items.length : 0), 0) <= 12, "No máximo 12 links por guia.")
    .refine((b) => b.every((x) => x.type !== "table" || x.rows.every((r) => r.length === x.head.length)), "Cada linha da tabela precisa do mesmo número de colunas."),
  checks: z.array(check).max(10),
});
export type GuideDoc = z.infer<typeof guideDocSchema>;

export function parseGuide(value: unknown): GuideDoc | null {
  const r = guideDocSchema.safeParse(value);
  return r.success ? r.data : null;
}

/** O que impede publicar (lista vazia = pode). */
export function publishProblems(value: unknown): string[] {
  const r = guideDocSchema.safeParse(value);
  if (!r.success) return r.error.issues.map((i) => `${i.path.join(".") || "guia"}: ${i.message}`);
  return r.data.checks.filter((c) => !c.done).map((c) => `Confira antes de publicar: ${c.question}`);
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
const textsSchema = z.object({
  listEyebrow: text(40), listTitle: text(90), listIntro: text(400), listSeoTitle: text(60), listSeoDescription: text(155),
  ctaTitle: text(120), ctaText: text(300), ctaButton: text(60), maintenanceTitle: text(90), footerLabel: text(30),
  answerLabel: text(30), readLabel: text(30), othersTitle: text(60), categoryLines: z.array(categoryLine).max(20),
}).partial();

/** Textos salvos no painel por cima dos padrões; salvo estragado = padrões. */
export function resolveGuideTexts(stored: unknown): GuideTexts {
  const r = textsSchema.safeParse(stored ?? {});
  return r.success ? { ...GUIDE_TEXT_DEFAULTS, ...r.data } : GUIDE_TEXT_DEFAULTS;
}
