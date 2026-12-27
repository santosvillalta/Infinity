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

export function contradicts(sku: string, title: string): boolean {
  const a = pitches(sku), b = pitches(title);
  if (a.size && b.size && ![...a].some((p) => b.has(p))) return true;
  const x = place(sku), y = place(title);
  return !!x && !!y && x !== y;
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
