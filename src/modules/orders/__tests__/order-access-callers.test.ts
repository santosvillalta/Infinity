/**
 * R-71 (acompanhamento, revisão do PR #24): `addOwnedOrder` EMITE permissão de pedido para o id que recebe — o tipo
 * `VerifiedOrderId` não barra esse id. Só pode ser chamada onde o servidor PROVOU a posse: logo depois de criar o pedido
 * (checkout) ou de validar o código enviado ao e-mail da compra ("Meus pedidos"). Chamador novo entra nesta lista de
 * propósito, com revisão.
 *
 * Conta TODA menção do identificador (não só `addOwnedOrder(`): import com alias, reexport, uso como valor, `.call(`, `?.(`
 * e arquivos .js também aparecem. Os dois arquivos liberados são `"use server"` (toda função exportada é um endpoint
 * público), então cada um tem exatamente o import + 1 chamada — uma action nova que emita permissão muda a contagem.
 * Comentário que cite o nome também conta: o teste falha (nunca passa em silêncio) e a contagem é revista.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../..");
const ROOT = path.dirname(SRC);
const EXPECTED: Record<string, number> = {
  "src/app/(storefront)/checkout/actions.ts": 2,       // import + chamada logo depois de criar o pedido
  "src/app/(storefront)/meus-pedidos/actions.ts": 2,   // import + chamada depois do código do e-mail da compra
  "src/modules/orders/order-access.ts": 3,             // a definição + 2 menções no comentário do VerifiedOrderId
};
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) { if (p !== path.join(SRC, "generated")) walk(p, out); }   // só o client do Prisma
    else if (/\.[cm]?[jt]sx?$/.test(f) && !/\.test\.[cm]?[jt]sx?$/.test(f)) out.push(p);
  }
  return out;
}

describe("R-71 — quem pode emitir permissão de pedido", () => {
  it("addOwnedOrder só aparece onde a posse foi provada no servidor (checkout e código de 'Meus pedidos'), 1 chamada em cada", () => {
    const uses: Record<string, number> = {};
    for (const p of walk(SRC)) {
      const n = (readFileSync(p, "utf8").match(/\baddOwnedOrder\b/g) ?? []).length;
      if (n > 0) uses[path.relative(ROOT, p).split(path.sep).join("/")] = n;
    }
    expect(uses).toEqual(EXPECTED);
  });
});
