import { describe, expect, it } from "vitest";
import { resolveOrderDiscount } from "../coupons.service";

/**
 * Autorrevisão Arq 51 (R-221): o pedido trava os cupons envolvidos (digitado + do parceiro) em ORDEM FIXA, pelo código. Antes travava
 * "digitado, depois parceiro": quem digitasse o código interno de OUTRO parceiro tendo o cookie de um parceiro fazia duas transações
 * travarem os mesmos dois cupons em ordem inversa (deadlock: o Postgres derruba uma). O desconto nunca valia; o erro era evitável.
 */
function fakeTx() {
  const locked: string[] = [];
  const tx = {
    $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => { locked.push(String(values[0])); return []; },
    coupon: { findUnique: async () => null },
  };
  return { tx: tx as never, locked };
}

describe("resolveOrderDiscount — ordem das travas", () => {
  it("digitado e parceiro: trava em ordem alfabética do código, nos dois sentidos", async () => {
    const a = fakeTx();
    await resolveOrderDiscount({ typedCode: "PARCEIRO-ZETA", partner: { id: "p1", couponCode: "PARCEIRO-ALFA" }, subtotalCents: 10_000, customerId: null, client: a.tx, lock: true });
    const b = fakeTx();
    await resolveOrderDiscount({ typedCode: "parceiro-alfa ", partner: { id: "p2", couponCode: "PARCEIRO-ZETA" }, subtotalCents: 10_000, customerId: null, client: b.tx, lock: true });
    expect(a.locked).toEqual(["PARCEIRO-ALFA", "PARCEIRO-ZETA"]);
    expect(b.locked).toEqual(["PARCEIRO-ALFA", "PARCEIRO-ZETA"]);
  });

  it("o mesmo código digitado e do parceiro: uma trava só; sem lock: nenhuma", async () => {
    const a = fakeTx();
    await resolveOrderDiscount({ typedCode: "PARCEIRO-ALFA", partner: { id: "p1", couponCode: "PARCEIRO-ALFA" }, subtotalCents: 10_000, customerId: null, client: a.tx, lock: true });
    expect(a.locked).toEqual(["PARCEIRO-ALFA"]);
    const b = fakeTx();
    await resolveOrderDiscount({ typedCode: "X", partner: null, subtotalCents: 10_000, customerId: null, client: b.tx });
    expect(b.locked).toEqual([]);
  });
});
