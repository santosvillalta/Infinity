/** Arq 51 (§10): as posições ficam em `partners.display`; `{}` = tudo ligado; lixo no banco nunca derruba a loja. */
import { describe, expect, it } from "vitest";
import { DEFAULT_POSITIONS, PARTNER_POSITIONS, parsePositions, positionsFromForm, storedPositions, withPositions } from "../partner-display";

describe("posições do parceiro", () => {
  it("as posições do pedido do dono (PR 3: os cartões)", () => {
    expect([...PARTNER_POSITIONS]).toEqual(["topo", "cartoes", "produto", "carrinho", "checkout", "email", "pedido"]);
  });
  it("leitura tolerante: vazio, lixo ou campo estranho = padrão daquela posição", () => {
    for (const v of [{}, null, undefined, [], "x", 3, { positions: null }, { positions: [] }, { positions: "x" }]) expect(storedPositions(v), JSON.stringify(v)).toEqual(DEFAULT_POSITIONS);
    expect(storedPositions({ positions: { topo: false, produto: "não", carrinho: 0 } })).toEqual({ ...DEFAULT_POSITIONS, topo: false });
  });
  it("gravação estrita: campo a mais, faltando ou não booleano é recusado", () => {
    expect(() => parsePositions({ ...DEFAULT_POSITIONS, extra: true })).toThrow();
    expect(() => parsePositions({ topo: true })).toThrow();
    expect(() => parsePositions({ ...DEFAULT_POSITIONS, topo: "on" })).toThrow();
  });
  it("formulário: caixa marcada = 'on'", () => {
    expect(positionsFromForm((k) => (k === "pos_topo" ? "on" : ""))).toEqual({ topo: true, cartoes: false, produto: false, carrinho: false, checkout: false, email: false, pedido: false });
  });
  it("gravar posições mantém outras chaves que já existirem (textos e cor do PR 2)", () => {
    expect(withPositions({ texts: { topo: "oi" } }, DEFAULT_POSITIONS)).toEqual({ texts: { topo: "oi" }, positions: DEFAULT_POSITIONS });
    expect(withPositions(null, DEFAULT_POSITIONS)).toEqual({ positions: DEFAULT_POSITIONS });
  });
});
