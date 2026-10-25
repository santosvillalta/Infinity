/** Lote L4 (docs/03-funcionalidades/UIUX_L4_NUMEROS_E_PLURAIS.md): formatador único de número, plural e porcentagem. */
import { describe, expect, it } from "vitest";
import { num, pct, plural } from "@/lib/pt-format";

describe("pt-format", () => {
  it("num: ponto de milhar", () => {
    expect(num(43000)).toBe("43.000");
    expect(num(40312)).toBe("40.312");
    expect(num(7)).toBe("7");
  });
  it("plural: 1 no singular; 0 e 2+ no plural (português)", () => {
    expect(plural(1, "pedido", "pedidos")).toBe("1 pedido");
    expect(plural(0, "pedido", "pedidos")).toBe("0 pedidos");
    expect(plural(2, "sessão", "sessões")).toBe("2 sessões");
    expect(plural(1200, "item", "itens")).toBe("1.200 itens");
  });
  it("pct: vírgula, mesmo arredondamento de antes, e '—' sem valor", () => {
    expect(pct(0.622)).toBe("62,2%");
    expect(pct(0)).toBe("0,0%");
    expect(pct(-0.111)).toBe("-11,1%");
    expect(pct(0.5, 0)).toBe("50%");
    expect(pct(null)).toBe("—");
    expect(pct(undefined)).toBe("—");
  });
  it("os formatadores antigos de porcentagem passam a dar vírgula (finance-ui era o do ponto)", async () => {
    const { pct: financePct } = await import("@/components/admin/finance-ui");
    expect(financePct(0.622)).toBe("62,2%");
  });
});
