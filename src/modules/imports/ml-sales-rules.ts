/**
 * R-229 — regras PURAS da venda importada do Mercado Livre (sem banco): qual é o identificador de cada linha.
 * SKU; sem SKU, o título do anúncio. SKU que CONTRADIZ o título (passo do painel ou indoor×outdoor) não vale: o vínculo fica no título,
 * e o vínculo do SKU não é usado nem alterado.
 */
export const collapseSpaces = (s: string) => s.replace(/\s+/g, " ").trim();

/** Passo do painel em dígitos: "P3.9", "P3,91" e o "P39" dos códigos são "39"; "P2" e "P2.0" são "2"; "P10" é "10". */
const pitches = (s: string) => new Set([...s.toUpperCase().matchAll(/\bP ?(\d{1,2})(?:[.,](\d{1,2}))?(?!\d)/g)]
  .map((m) => m[1] + (m[2] && Number(m[2]) > 0 ? m[2][0] : "")));
/** "indoor", "outdoor" ou null (nenhum dos dois, ou os dois: "Indoor/outdoor" não contradiz nada). */
const place = (s: string) => {
  const i = /\b(indoor|interno)\b/i.test(s), o = /\b(outdoor|externo)\b/i.test(s);
  return i === o ? null : i ? "indoor" : "outdoor";
};

/** Só no CÓDIGO: "-IN" e "-OUT" também dizem o ambiente ("PIX-P39-IN"). No título não ("Plug-in"). */
const codePlace = (sku: string) => {
  const found = new Set([...sku.matchAll(/(?<=[-_ ])(IN|OUT)(?![A-Za-z0-9])/gi)].map((m) => (m[1].toUpperCase() === "IN" ? "indoor" : "outdoor")));
  return found.size === 1 ? [...found][0] : null;
};

export function contradicts(sku: string, title: string): boolean {
  const a = pitches(sku), b = pitches(title);
  if (a.size && b.size && ![...a].some((p) => b.has(p))) return true;
  const x = place(sku) ?? codePlace(sku), y = place(title);
  return !!x && !!y && x !== y;
}

/** Tamanho do pacote que o anúncio declara: número, "?" (mais de um: não dá para decidir) ou null (não diz). */
export type Size = number | "?" | null;
/** "(Kit Pcb P3.9: 1 Pcb + 100 Pixels …)" é a COMPOSIÇÃO de um kit, igual nos dois componentes: não é o tamanho deste anúncio. */
const KIT_COMPOSITION = /\(\s*kit\b[^()]*:.*$/i;
const QTY = String.raw`(\d{1,3}(?:\.\d{3})+|\d{1,6})`;
const SIZE_PATTERNS = [
  new RegExp(String.raw`\bkit\s*(?:com |de |c/)?\s*${QTY}(?![\d.,]*\s?(?:v|a|w|mm|cm|m|hz|k|x|vias)\b)(?![\d.,]*x)`, "giu"),          // Kit 100, Kit com 1.000
  new RegExp(String.raw`(?<![\p{L}\d.,/])${QTY}\s*-?\s*(?:un|und|unid\p{L}*|pcs?|pçs?|peças?|pecas?|pixels?|l[aâ]mpadas?|leds?|itens)(?![\p{L}\d])`, "giu"),   // 100 Un, 500 pixels
  new RegExp(String.raw`(?:quantidade|unidades|tamanho|kit|pacote)\s*:\s*${QTY}`, "giu"),                                  // Quantidade : 100
  /(?<![\p{L}\d.,/x#-])(\d{1,3}\.\d{3})(?![\p{L}\d.,/x])/giu,                                                                   // 1.000
  /(?<![\p{L}\d.,/x#-])([1-9]\d{0,3}00)(?![\d.,]*\s?(?:v|a|w|mm|cm|m|hz|k|x|vias)\b)(?![\p{L}\d.,/])/giu,                          // 100, 500, 1000 soltos
];
function sizeIn(text: string): Size {
  const t = text.replace(KIT_COMPOSITION, " ");
  const found = new Set(SIZE_PATTERNS.flatMap((p) => [...t.matchAll(p)].map((m) => Number(m[1].replace(/\./g, "")))).filter((n) => n > 0));
  return found.size === 0 ? null : found.size === 1 ? [...found][0] : "?";
}
/** A variação do anúncio é a escolha específica do comprador: se ela diz o tamanho, vale ela; senão, o título. */
export function declaredSize(variation: string | null | undefined, title: string | null | undefined): Size {
  return sizeIn((variation ?? "").trim()) ?? sizeIn((title ?? "").slice(0, 600));
}
/** Identificador de UM tamanho (ex.: "PIX-KIT · 100 un"). */
export function sizedCode(base: string, size: Size): string {
  const tail = size === null ? " · tamanho não informado" : size === "?" ? " · tamanho incerto" : ` · ${size} un`;
  return base.slice(0, CODE_MAX - tail.length).trim() + tail;
}

/** Tamanho máximo do identificador (`aliasInputSchema`). */
export const CODE_MAX = 200;
export type CodeReason = null | "sem-codigo" | "nao-combina";

export function identifyCode(sku: string, title: string | null | undefined): { code: string; reason: CodeReason } {
  const s = sku.trim();
  const t = collapseSpaces(title ?? "").slice(0, CODE_MAX).trim();
  if (!s) return { code: t, reason: "sem-codigo" };
  if (t && contradicts(s, t)) return { code: t, reason: "nao-combina" };
  return { code: s, reason: null };
}
