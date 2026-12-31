/**
 * R-237 P3 (docs/03-funcionalidades/PRECO_DO_ENVIO_NO_PEDIDO.md) — regras PURAS do quadro "Preço do envio no Melhor Envio": a caixa
 * sugerida, o que foi digitado, as frases de comparação. Sem banco e sem rede (a tela e o servidor usam as mesmas).
 */
import { formatBRL } from "@/lib/money";

export const MAX_BOXES = 10;
/** Como se digita: peso em gramas, medidas em centímetros (com vírgula). */
export type BoxFields = { weight: string; height: string; width: string; length: string };
export type Box = { weightGrams: number; heightMm: number; widthMm: number; lengthMm: number };
export const EMPTY_BOX: BoxFields = { weight: "", height: "", width: "", length: "" };

const cm = (mm: number) => String(mm / 10).replace(".", ",");

/** Ponto de partida: itens empilhados (peso e altura somados; largura e comprimento, os maiores). Item sem cadastro → tudo vazio. */
export function suggestBox(items: readonly { quantity: number; volume: Box | null }[]): BoxFields {
  if (!items.length || items.some((i) => !i.volume)) return { ...EMPTY_BOX };
  const v = items.map((i) => ({ q: i.quantity, ...i.volume! }));
  return {
    weight: String(v.reduce((s, i) => s + i.weightGrams * i.q, 0)),
    height: cm(v.reduce((s, i) => s + i.heightMm * i.q, 0)),
    width: cm(Math.max(...v.map((i) => i.widthMm))),
    length: cm(Math.max(...v.map((i) => i.lengthMm))),
  };
}

const grams = (s: unknown) => (typeof s === "string" && /^\d{1,6}$/.test(s.trim()) && +s >= 1 && +s <= 200_000 ? +s : null);
const millimeters = (s: unknown) => {
  if (typeof s !== "string" || !/^\d{1,3}([.,]\d)?$/.test(s.trim())) return null;
  const mm = Math.round(Number(s.trim().replace(",", ".")) * 10);
  return mm >= 1 && mm <= 3_000 ? mm : null;
};

/** número bem escrito, mas acima do que o formulário aceita */
const over = (s: unknown, max: number) => typeof s === "string" && /^\d+([.,]\d+)?$/.test(s.trim()) && Number(s.trim().replace(",", ".")) > max;

export function parseBoxes(raw: unknown): { boxes: Box[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_BOXES) return { error: `Informe de 1 a ${MAX_BOXES} caixas.` };
  const boxes: Box[] = [];
  for (const [n, r] of raw.entries()) {
    const f = (r ?? {}) as Partial<BoxFields>;
    const b = { weightGrams: grams(f.weight), heightMm: millimeters(f.height), widthMm: millimeters(f.width), lengthMm: millimeters(f.length) };
    if (over(f.weight, 200_000) || [f.height, f.width, f.length].some((s) => over(s, 300))) {
      return { error: `A caixa${raw.length > 1 ? ` ${n + 1}` : ""} passa do limite deste formulário: até 200 kg de peso e 300 cm em cada medida. Divida em mais caixas.` };
    }
    if (Object.values(b).some((x) => x === null)) {
      return { error: `Preencha peso (em gramas, sem ponto) e as três medidas (em cm)${raw.length > 1 ? ` da caixa ${n + 1}` : ""}.` };
    }
    boxes.push(b as Box);
  }
  return { boxes };
}

/** Valor declarado (o dos itens) dividido entre as caixas; a sobra dos centavos vai para as primeiras. */
export function splitDeclared(totalCents: number, n: number): number[] {
  const base = Math.floor(totalCents / n);
  return Array.from({ length: n }, (_, i) => base + (i < totalCents - base * n ? 1 : 0));
}

export type Compared = { tone: "worse" | "better" | "even"; text: string };
/** O que a loja já pagaria deste frete: o frete grátis com teto e, com cupom de frete, também o restante cotado. */
export function plannedByStore(chosen: Chosen): number {
  return (chosen?.storeSubsidyCents ?? 0) + (chosen?.freeByCoupon ? chosen.quotedCents ?? 0 : 0);
}
/** Com parte da loja já prevista, a linha separa o previsto do que passa dele: o mesmo dinheiro não conta duas vezes. */
export function comparedToPaid(paidCents: number, priceCents: number, plannedCents = 0): Compared {
  if (plannedCents > 0) {
    const total = paidCents + plannedCents;
    if (priceCents > total) return { tone: "worse", text: `${formatBRL(priceCents - total)} além do previsto` };
    if (priceCents === total) return { tone: "even", text: `a loja paga ${formatBRL(plannedCents)}, como previsto` };
    if (priceCents >= paidCents) return { tone: "better", text: `sobram ${formatBRL(total - priceCents)} do previsto` };
    return { tone: "better", text: `a loja não paga nada e ainda sobra ${formatBRL(paidCents - priceCents)}` };
  }
  if (priceCents > paidCents) return { tone: "worse", text: `a loja paga ${formatBRL(priceCents - paidCents)} a mais` };
  if (priceCents < paidCents) return { tone: "better", text: `sobra ${formatBRL(paidCents - priceCents)}` };
  return { tone: "even", text: "igual ao que o cliente pagou" };
}

export type Chosen = { provider?: string; displayName?: string; priceStatus?: string; storeSubsidyCents?: number; freeByCoupon?: boolean; quotedCents?: number } | null;
export function paidSentence(shippingCents: number, chosen: Chosen): string {
  if (chosen?.priceStatus === "not_quoted") return "O frete deste pedido ficou a combinar.";
  if (chosen?.provider === "quote" && shippingCents > 0) return `O cliente pagou ${formatBRL(shippingCents)} de frete, combinado no orçamento.`;   // não houve escolha de serviço
  const name = chosen?.displayName;
  const main = shippingCents === 0 ? `O cliente não pagou frete.${name ? ` Escolheu ${name}.` : ""}`
    : `O cliente pagou ${formatBRL(shippingCents)} de frete${name ? ` e escolheu ${name}` : ""}.`;
  const planned = plannedByStore(chosen);
  return planned ? `${main} A loja já ia pagar ${formatBRL(planned)} desse frete.` : main;
}
