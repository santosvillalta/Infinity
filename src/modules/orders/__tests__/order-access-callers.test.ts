/**
 * R-71 (acompanhamento, revisão do PR #24): `addOwnedOrder` EMITE permissão de pedido para o id que recebe — o tipo
 * `VerifiedOrderId` não barra esse id. Só pode ser chamada onde o servidor PROVOU a posse: logo depois de criar o pedido
 * (checkout) ou de validar o código enviado ao e-mail da compra ("Meus pedidos"). Chamador novo entra nesta lista de
 * propósito, com revisão.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ALLOWED = new Set(["src/app/(storefront)/checkout/actions.ts", "src/app/(storefront)/meus-pedidos/actions.ts", "src/modules/orders/order-access.ts"]);
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== "generated" && f !== "__tests__") walk(p, out); }
    else if (/\.(ts|tsx)$/.test(f)) out.push(p.split(path.sep).join("/"));
  }
  return out;
}

describe("R-71 — quem pode emitir permissão de pedido", () => {
  it("addOwnedOrder só é chamada onde a posse foi provada no servidor (checkout e código de 'Meus pedidos')", () => {
    const callers = walk("src").filter((f) => /\baddOwnedOrder\s*\(/.test(readFileSync(f, "utf8")));
    expect(callers.filter((f) => !ALLOWED.has(f))).toEqual([]);
    expect(callers).toContain("src/app/(storefront)/checkout/actions.ts");      // a busca enxerga os chamadores reais
  });
});
