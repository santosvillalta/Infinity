/**
 * R-190 (docs/03-funcionalidades/R-190_FRETE_GRATIS_ATE_TETO.md) — frete grátis com TETO, fonte única: a partir de "frete grátis a partir de",
 * a loja paga até `capCents` do frete cotado de cada opção; acima disso o cliente paga a diferença (decisão do dono, 01/11/2026). Aplicado em
 * `quoteShipping`, depois do cache das cotações: revisão do checkout, pedido, página do produto e "Testar frete" veem o mesmo valor.
 */
import { db } from "@/lib/db";
import { getSetting } from "@/modules/settings/settings.service";
import { formatBRL } from "@/lib/money";
import type { ShippingOption } from "./ports/shipping-provider";

export const FREE_SHIPPING_CAP_KEY = "shipping.free_shipping_cap_cents";
/** Teto padrão (R$ 30,00, decisão do dono) quando a setting não existe — o banco de produção não tem a linha até a 1ª gravação no painel. */
export const FREE_SHIPPING_CAP_DEFAULT_CENTS = 3000;
/** Maior teto aceito no painel (R$ 500,00): um zero a mais por engano não vira frete inteiro pago pela loja. */
export const FREE_SHIPPING_CAP_MAX_CENTS = 50_000;

/**
 * Onde a loja ajuda (docs/03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md): "all" = em todas as entregas (o R-190 de sempre: cada opção perde até o
 * teto); "cheapest" = pela entrega mais barata (a mesma ajuda sai de todas: o menor entre o preço da mais barata e o teto — só a mais barata fica grátis).
 */
export type FreeShippingMode = "cheapest" | "all";
export const FREE_SHIPPING_MODE_KEY = "shipping.free_shipping_mode";
/** Sem escolha gravada vale "Em todas as entregas": instalar o código não muda nada até o dono escolher no painel. */
export const FREE_SHIPPING_MODE_DEFAULT: FreeShippingMode = "all";

/** `mode` ausente na política = "all" (os usos e testes do R-190 não passam a escolha). */
export type FreeShippingPolicy = { freeAboveCents: number | null; capCents: number; mode?: FreeShippingMode };

/**
 * Teto gravado → centavos. Linha AUSENTE (`undefined`) = o padrão (decisão do dono); valor gravado fora do formato (texto, fracionado, negativo,
 * acima do máximo) falha FECHADO: 0, a loja não abate nada (B-2 da revisão do #208 — em dinheiro, na dúvida, não paga).
 */
export function validCap(v: unknown): number {
  if (v === undefined) return FREE_SHIPPING_CAP_DEFAULT_CENTS;
  if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= FREE_SHIPPING_CAP_MAX_CENTS) return v;
  console.error(JSON.stringify({ level: "error", event: "shipping.free_shipping_cap.invalid", key: FREE_SHIPPING_CAP_KEY, note: "teto do frete grátis fora do formato: sem abatimento até salvar de novo no painel" }));
  return 0;
}

/**
 * Escolha gravada → "cheapest" | "all". Linha AUSENTE (`undefined`) = "all" (instalar não muda nada); valor gravado fora das duas opções (texto qualquer,
 * vazio, número, nulo) → "cheapest", a regra em que a loja paga MENOS (em dinheiro, na dúvida, paga menos), com registro no log.
 */
export function validMode(v: unknown): FreeShippingMode {
  if (v === undefined) return FREE_SHIPPING_MODE_DEFAULT;
  if (v === "cheapest" || v === "all") return v;
  console.error(JSON.stringify({ level: "error", event: "shipping.free_shipping_mode.invalid", key: FREE_SHIPPING_MODE_KEY, note: "escolha do frete grátis fora do formato: vale 'pela entrega mais barata' (a loja paga menos) até salvar de novo no painel" }));
  return "cheapest";
}

/**
 * A política vigente. "A partir de" continua em `shipping_methods.config.freeAboveCents` da tabela própria (onde o painel sempre gravou), lido
 * MESMO com a tabela desligada: é a regra da loja, não da tabela. Valor que não é inteiro ≥ 1 = sem frete grátis.
 */
export async function getFreeShippingPolicy(): Promise<FreeShippingPolicy> {
  const [method, cap, mode] = await Promise.all([
    db.shippingMethod.findFirst({ where: { provider: "internal_table" }, select: { config: true } }),
    getSetting<unknown>(FREE_SHIPPING_CAP_KEY, undefined),
    getSetting<unknown>(FREE_SHIPPING_MODE_KEY, undefined),
  ]);
  const above = (method?.config as { freeAboveCents?: unknown } | null)?.freeAboveCents;
  return { freeAboveCents: typeof above === "number" && Number.isInteger(above) && above >= 1 ? above : null, capCents: validCap(cap), mode: validMode(mode) };
}

/** Pura (Arq 23, PR B): o que a página do produto pode anunciar. Sem "a partir de" ou com teto 0 → `null` (a linha some). */
export function freeShippingHighlight(p: FreeShippingPolicy): { capCents: number; freeAboveCents: number } | null {
  return p.freeAboveCents != null && p.capCents > 0 ? { capCents: p.capCents, freeAboveCents: p.freeAboveCents } : null;
}

/**
 * Pura — A ÚNICA conta do frete grátis (produto, finalização, pedido, carrinho por link e "Testar frete" passam por aqui).
 * Abaixo do valor, sem "a partir de" ou com teto 0: as opções como vieram. Senão, cada opção COTADA com preço > 0 perde a AJUDA:
 *  - "all" (padrão, o R-190): a ajuda de cada opção é o menor entre o preço dela e o teto;
 *  - "cheapest": a ajuda é a MESMA em todas — o menor entre o preço da opção cotada mais barata (> 0) e o teto. Como a mais barata custa ≤ qualquer
 *    outra, ajuda + cliente = preço cotado sempre, e a loja nunca paga mais que em "all". Empate na mais barata: as duas ficam grátis.
 * Zerou → "free" (frete grátis de verdade); sobrou → "quoted" com a diferença e a nota. Retirada (já "free"), "a combinar" ("not_quoted", que nunca
 * vira grátis) e cotação de R$ 0,00 não mudam e NÃO contam como "a mais barata". `storeSubsidyCents` = quanto a loja paga (o pedido grava, com o valor cotado).
 */
export function applyFreeShipping(options: readonly ShippingOption[], subtotalCents: number, policy: FreeShippingPolicy): ShippingOption[] {
  if (policy.freeAboveCents == null || policy.capCents <= 0 || subtotalCents < policy.freeAboveCents) return [...options];
  const counts = (o: ShippingOption) => o.priceStatus === "quoted" && o.priceCents > 0;
  const cheapestCents = policy.mode === "cheapest" ? Math.min(...options.filter(counts).map((o) => o.priceCents)) : Infinity;
  return options.map((o) => {
    if (!counts(o)) return o;
    const subsidy = Math.min(o.priceCents, policy.capCents, cheapestCents);
    const priceCents = o.priceCents - subsidy;
    const note = priceCents === 0 ? "Frete grátis para este pedido" : `A loja paga ${formatBRL(subsidy)} deste frete`;
    return { ...o, priceCents, priceStatus: priceCents === 0 ? "free" as const : "quoted" as const, storeSubsidyCents: subsidy, note: [note, o.note].filter(Boolean).join(" · ") };
  }).sort((a, b) => a.priceCents - b.priceCents);
}
