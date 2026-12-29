/**
 * R-227, B1 — toda ligação de uma tabela com produto tem uma decisão sobre o produto excluído (PRODUTOS_ARQUIVADOS.md §3.2).
 * Nasceu uma chave nova para produto? Decida aqui (e, se for escrita, passe pela trava e ponha um caso em `r227-trava-excluido.test.ts`).
 * A exclusão (B2) usa esta mesma lista para decidir o que bloqueia, o que apaga e o que fica.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** `trava`: a escrita confere o excluído (§3.2). `pedido`: só nasce ou muda por um pedido, que já recusa o excluído. `derivado`: não é escrita de cadastro. */
const DECIDIDO: Record<string, "trava" | "pedido" | "derivado"> = {
  "ProductImage.productId": "trava",
  "ProductVideo.productId": "trava",
  "ProductAttributeValue.productId": "derivado",        // sem escrita própria em src (carga inicial)
  "ProductAlias.productId": "trava",
  "SearchAlias.productId": "trava",
  "ProductOffer.productId": "trava",
  "BundleItem.bundleProductId": "trava",
  "BundleItem.componentProductId": "trava",
  "ProductCost.productId": "trava",
  "ChannelPrice.productId": "trava",
  "PromotionItem.productId": "trava",
  "PriceHistory.productId": "trava",                    // gravado junto com o preço
  "InventoryMovement.productId": "trava",
  "StockReservation.productId": "pedido",
  "CartItem.productId": "trava",
  "OrderItem.productId": "pedido",
  "QuoteItem.productId": "trava",
  "MarketplaceListing.productId": "trava",
  "MarketplaceListingVariant.productId": "trava",
  "ChannelOrderItem.productId": "trava",
  "ImportRow.resolvedProductId": "trava",               // a aplicação relê sob a trava
  "AnalyticsEvent.productId": "derivado",
  "AiInterpretation.productId": "derivado",
  "AttentionItem.productId": "derivado",
  "SupportCase.productId": "trava",
  "ProductQuestion.productId": "trava",
  "ProductReview.productId": "trava",
  "ProductReviewInviteUse.productId": "trava",          // nasce na mesma transação da avaliação
  "SlugRedirect.productId": "trava",                    // nasce na edição do produto
  "SharedCartItem.productId": "trava",                  // carrinho enviado por link (R-232)
};

/** `Modelo.campo` de tudo o que aponta para produto: chave de uma relação com `Product` ou coluna com nome de produto. */
function references(schema: string): string[] {
  const out = new Set<string>();
  for (const [, model, body] of schema.replace(/\r/g, "").matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)) {
    for (const line of body!.split("\n").map((l) => l.trim())) {
      const relation = /^\w+\s+Product\??\s.*@relation\([^)]*fields:\s*\[([^\]]+)\]/.exec(line);
      for (const f of relation?.[1]!.split(",") ?? []) out.add(`${model}.${f.trim()}`);
      const column = /^(\w*[pP]roductId)\s+String/.exec(line);
      if (column && column[1] !== "userProductId") out.add(`${model}.${column[1]}`);   // userProductId é o código do anúncio no ML
    }
  }
  return [...out].sort();
}

describe("R-227: ligações com produto", () => {
  const found = references(readFileSync(path.resolve(__dirname, "../../prisma/schema.prisma"), "utf8"));
  it("toda ligação do schema tem decisão, e a lista não tem sobra", () => {
    expect(found).toEqual(Object.keys(DECIDIDO).sort());
  });
  it("a leitura enxerga relação e coluna solta", () => {
    expect(references("model X {\n  dono    String  @map(\"d\")\n  peca    Product @relation(fields: [dono], references: [id])\n  outroProductId String?\n}\n"))
      .toEqual(["X.dono", "X.outroProductId"]);
  });
});
