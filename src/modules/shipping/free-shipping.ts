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

export type FreeShippingPolicy = { freeAboveCents: number | null; capCents: number };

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
 * A política vigente. "A partir de" continua em `shipping_methods.config.freeAboveCents` da tabela própria (onde o painel sempre gravou), lido
 * MESMO com a tabela desligada: é a regra da loja, não da tabela. Valor que não é inteiro ≥ 1 = sem frete grátis.
 */
export async function getFreeShippingPolicy(): Promise<FreeShippingPolicy> {
  const [method, cap] = await Promise.all([
    db.shippingMethod.findFirst({ where: { provider: "internal_table" }, select: { config: true } }),
    getSetting<unknown>(FREE_SHIPPING_CAP_KEY, undefined),
  ]);
  const above = (method?.config as { freeAboveCents?: unknown } | null)?.freeAboveCents;
  return { freeAboveCents: typeof above === "number" && Number.isInteger(above) && above >= 1 ? above : null, capCents: validCap(cap) };
}

/** Pura (Arq 23, PR B): o que a página do produto pode anunciar. Sem "a partir de" ou com teto 0 → `null` (a linha some). */
export function freeShippingHighlight(p: FreeShippingPolicy): { capCents: number; freeAboveCents: number } | null {
  return p.freeAboveCents != null && p.capCents > 0 ? { capCents: p.capCents, freeAboveCents: p.freeAboveCents } : null;
}

/**
 * Pura. Abaixo do valor, sem "a partir de" ou com teto 0: as opções como vieram. Senão, cada opção COTADA com preço > 0 perde até o teto:
 * zerou → "free" (frete grátis de verdade); sobrou → "quoted" com a diferença e a nota. Retirada (já "free") e "a combinar" ("not_quoted",
 * que nunca vira grátis) não mudam. `storeSubsidyCents` = quanto a loja paga (o pedido grava, com o valor cotado).
 */
export function applyFreeShipping(options: readonly ShippingOption[], subtotalCents: number, policy: FreeShippingPolicy): ShippingOption[] {
  if (policy.freeAboveCents == null || policy.capCents <= 0 || subtotalCents < policy.freeAboveCents) return [...options];
  return options.map((o) => {
    if (o.priceStatus !== "quoted" || o.priceCents <= 0) return o;
    const subsidy = Math.min(o.priceCents, policy.capCents);
    const priceCents = o.priceCents - subsidy;
    const note = priceCents === 0 ? "Frete grátis para este pedido" : `A loja paga ${formatBRL(subsidy)} deste frete`;
    return { ...o, priceCents, priceStatus: priceCents === 0 ? "free" as const : "quoted" as const, storeSubsidyCents: subsidy, note: [note, o.note].filter(Boolean).join(" · ") };
  }).sort((a, b) => a.priceCents - b.priceCents);
}
