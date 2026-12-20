/**
 * R-71 (acompanhamento, revisão do PR #24): `addOwnedOrder` EMITE permissão de pedido para o id que recebe — o tipo
 * `VerifiedOrderId` não barra esse id. Só pode ser chamada onde o servidor PROVOU a posse: logo depois de criar o pedido
 * (checkout) ou de validar o código enviado ao e-mail da compra ("Meus pedidos"). Chamador novo entra nesta lista de
 * propósito, com revisão.
 *
 * Conta TODA menção do identificador (não só `addOwnedOrder(`): import com alias, reexport, uso como valor, `.call(`, `?.(`
 * e arquivos .js também aparecem. Os dois arquivos liberados são `"use server"` (toda função exportada é um endpoint
 * público): cada um tem exatamente o import + 1 chamada, e a lista das suas funções exportadas é fixa (a de
 * `order-access.ts` também) — uma action ou função exportada nova, que chame `addOwnedOrder` ou o `sign` local direto ou por
 * um helper do mesmo arquivo, muda a contagem ou a lista. Quem assina permissão sem passar por `addOwnedOrder`
 * (`accessGrantMac` ou o segredo `serverSecret` direto) também é contado.
 * Comentário que cite um desses nomes também conta: o teste falha (nunca passa em silêncio) e a contagem é revista.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../..");
const ROOT = path.dirname(SRC);
const CHECKOUT = "src/app/(storefront)/checkout/actions.ts";
const LOOKUP = "src/app/(storefront)/meus-pedidos/actions.ts";
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) { if (p !== path.join(SRC, "generated")) walk(p, out); }   // só o client do Prisma
    else if (/\.[cm]?[jt]sx?$/.test(f) && !/\.test\.[cm]?[jt]sx?$/.test(f)) out.push(p);
  }
  return out;
}
const FILES = walk(SRC).map((p) => ({ rel: path.relative(ROOT, p).split(path.sep).join("/"), text: readFileSync(p, "utf8") }));
function mentions(name: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of FILES) { const n = (f.text.match(new RegExp(`\\b${name}\\b`, "g")) ?? []).length; if (n > 0) out[f.rel] = n; }
  return out;
}
/** Nomes exportados em tempo de execução (o que vira endpoint num arquivo "use server"); `export type` não conta. */
function runtimeExports(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/\bexport\s+(?:async\s+)?function\s*\*?\s*(\w+)/g)) names.add(m[1]!);
  for (const m of text.matchAll(/\bexport\s+(?:const|let|var|class)\s+(\w+)/g)) names.add(m[1]!);
  if (/\bexport\s+default\b/.test(text)) names.add("default");
  if (/\bexport\s*\*/.test(text)) names.add("*");
  for (const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) for (const part of m[1]!.split(",")) {
    const t = part.trim(); if (t && !t.startsWith("type ")) names.add(t.split(/\s+as\s+/).pop()!.trim());
  }
  return [...names].sort();
}
const text = (rel: string) => FILES.find((f) => f.rel === rel)!.text;

describe("R-71 — quem pode emitir permissão de pedido", () => {
  it("addOwnedOrder só aparece onde a posse foi provada no servidor (checkout e código de 'Meus pedidos'), 1 chamada em cada", () => {
    expect(mentions("addOwnedOrder")).toEqual({
      [CHECKOUT]: 2,                                    // import + chamada logo depois de criar o pedido
      [LOOKUP]: 2,                                      // import + chamada depois do código do e-mail da compra
      "src/modules/orders/order-access.ts": 3,          // a definição + 2 menções no comentário do VerifiedOrderId
    });
  });

  it("as actions dos dois arquivos liberados e as exportações de order-access são as de hoje — nova (mesmo por helper) passa por revisão", () => {
    expect(runtimeExports(text(CHECKOUT))).toEqual(["checkoutReviewAction", "checkoutShippingAction", "placeOrderAction"]);
    expect(runtimeExports(text(LOOKUP))).toEqual(["requestOrderCodeAction", "verifyOrderCodeAction"]);
    // o `sign` local de order-access assina sem citar addOwnedOrder nem accessGrantMac: função exportada nova muda esta lista
    // `grantsOrderCookie` (revisão do PR dos baixos, achado 6): decisão PURA de quando emitir — não assina nem lê o segredo
    expect(runtimeExports(text("src/modules/orders/order-access.ts"))).toEqual(["ORDERS_COOKIE", "addOwnedOrder", "canAccessOrder", "grantsOrderCookie", "ordersCookieOptions", "parseOwnedOrders"]);
  });

  it("r230 B-3: toda chamada a accessGrantMac no módulo do convite usa rótulo `review-…` (nunca `order|` nem `quote|`)", () => {
    const src = text("src/modules/product-feedback/review-invite-token.ts");
    const labels = [...src.matchAll(/accessGrantMac\(`([^`]*)`/g)].map((m) => m[1]!);
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l.startsWith("review-")).toBe(true);
  });

  it("ninguém assina permissão por fora: accessGrantMac e o segredo do servidor só nos módulos de permissão e de código", () => {
    expect(mentions("accessGrantMac")).toEqual({
      "src/lib/access-grant.ts": 1,                     // a definição
      "src/modules/orders/order-access.ts": 2,          // import + assinatura `order|…` (dentro de addOwnedOrder/parse)
      "src/modules/product-feedback/review-invite-token.ts": 4,   // R-218: import + comentário + links `review-invite|…` e `review-optout|…` (NÃO é permissão de pedido: só dá direito a UMA avaliação e ao descadastro)
      "src/modules/quotes/quote-access.ts": 2,          // import + assinatura `quote|…` (permissão de orçamento)
    });
    expect(mentions("serverSecret")).toEqual({
      "src/lib/access-grant.ts": 2,                     // a definição + uso no accessGrantMac
      "src/modules/customers/customer-auth.service.ts": 2,   // import + HMAC dos códigos de acesso (rótulo próprio)
      "src/modules/product-feedback/review-invite-token.ts": 2,   // R-218: import + HMAC do e-mail para o descadastro (rótulo `review-optout-email|`)
      "src/modules/conversion-measurement/ads.service.ts": 2,   // R-220 (#233, B-3): import + HMAC do código da venda enviado ao Google (rótulo `purchase-conversion:v1:`; NÃO assina permissão nenhuma)
      "src/modules/auth/admin-mfa.service.ts": 2,       // import + HMAC dos códigos de recuperação do 2FA (rótulo `admin-recovery|`; 3ª revisão do #69, R3-1)
      "src/modules/partners/partner-cookie.ts": 2,      // R-221 (Arq 51): import + HMAC do cookie do link de parceiro (rótulo `partner|`; só o apelido e a validade — NÃO dá acesso a nada, só o desconto do parceiro ativo)
    });
  });
});
